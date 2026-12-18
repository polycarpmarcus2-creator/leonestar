import { initPage } from './layout.js';
import { api } from './api.js';
import { money } from './format.js';

const user = await initPage();
if (!user) throw new Error('Authentication required');

const conversation = document.getElementById('conversationContent');
const scrollArea = document.getElementById('conversationScroll');
const textarea = document.getElementById('messageInput');
const sendButton = document.getElementById('sendButton');
const fileInput = document.getElementById('fileInput');
const attachmentList = document.getElementById('attachmentList');
const modelPicker = document.getElementById('modelPicker');
const modelMenu = document.getElementById('modelMenu');
const paletteBackdrop = document.getElementById('paletteBackdrop');
const paletteSearch = document.getElementById('paletteSearch');
const paletteResults = document.getElementById('paletteResults');
const sidebar = document.getElementById('assistantSidebar');
const selectedFiles = [];
const messages = [];
let generating = false;
let streamTimer = null;
let toastTimer = null;
let paletteIndex = 0;
let activeModel = 'AegisFlow Assistant';
let requestController = null;

const openingMessages = [
  {
    role: 'assistant',
    content: 'Hello! I’m the Leonestar Cyber POS assistant. I can help with checkout, print jobs, printers, receipts, and using the system. What do you need?',
  },
];

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function highlightCode(source) {
  const pattern = /(\/\/[^\n]*|#[^\n]*|`(?:\\.|[^`])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:const|let|var|function|return|if|else|true|false|null|new|class|async|await)\b|\b\d+(?:\.\d+)?\b|\b[a-zA-Z_$][\w$]*(?=\s*\())/g;
  let html = '';
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    html += escapeHtml(source.slice(last, match.index));
    const token = match[0];
    let kind = 'syntax-function';
    if (/^(\/\/|#)/.test(token)) kind = 'syntax-comment';
    else if (/^[`"']/.test(token)) kind = 'syntax-string';
    else if (/^\d/.test(token)) kind = 'syntax-number';
    else if (/^(const|let|var|function|return|if|else|true|false|null|new|class|async|await)$/.test(token)) kind = 'syntax-keyword';
    html += `<span class="${kind}">${escapeHtml(token)}</span>`;
    last = match.index + token.length;
  }
  return html + escapeHtml(source.slice(last));
}

function renderInline(text) {
  let html = escapeHtml(text);
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
  return html;
}

function renderMarkdown(markdown, messageId) {
  const lines = String(markdown).split('\n');
  const output = [];
  let paragraph = [];
  let listType = '';
  let listItems = [];
  let codeIndex = 0;
  const flushParagraph = () => {
    if (paragraph.length) output.push(`<p>${paragraph.map(renderInline).join('<br>')}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (listItems.length) output.push(`<${listType}>${listItems.map((item) => `<li>${renderInline(item)}</li>`).join('')}</${listType}>`);
    listItems = [];
    listType = '';
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.startsWith('```')) {
      flushParagraph();
      flushList();
      const language = line.slice(3).trim() || 'code';
      const codeLines = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith('```')) codeLines.push(lines[index++]);
      const code = codeLines.join('\n');
      output.push(`<div class="code-block"><div class="code-toolbar"><span>${escapeHtml(language)}</span><button class="code-copy" type="button" data-copy-code="${messageId}" data-code-index="${codeIndex++}"><i class="bi bi-copy"></i><span>Copy</span></button></div><pre><code>${highlightCode(code)}</code></pre></div>`);
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph(); flushList();
      output.push(`<h3>${renderInline(heading[2])}</h3>`);
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (bullet || ordered) {
      flushParagraph();
      const nextType = bullet ? 'ul' : 'ol';
      if (listType && listType !== nextType) flushList();
      listType = nextType;
      listItems.push((bullet || ordered)[1]);
      continue;
    }
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    flushList();
    paragraph.push(line);
  }
  flushParagraph(); flushList();
  return output.join('');
}

function messagePlainText(message) {
  return message.content || '';
}

function renderMessage(message, index) {
  const userMessage = message.role === 'user';
  const wrapper = document.createElement('article');
  wrapper.className = `chat-message ${userMessage ? 'user-message' : 'assistant-message'}`;
  wrapper.dataset.messageIndex = String(index);
  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.innerHTML = userMessage ? '<i class="bi bi-person-fill"></i>' : '<i class="bi bi-stars"></i>';
  const body = document.createElement('div');
  body.className = 'message-body';
  body.innerHTML = renderMarkdown(message.content, message.id);
  if (message.streaming) body.insertAdjacentHTML('beforeend', '<span class="typing-caret" aria-label="Assistant is typing"></span>');
  if (!userMessage && !message.streaming) {
    const actions = document.createElement('div');
    actions.className = 'message-actions';
    actions.innerHTML = `<button class="message-action" type="button" data-message-action="copy" title="Copy message" aria-label="Copy message"><i class="bi bi-copy"></i></button><button class="message-action" type="button" data-message-action="regenerate" title="Regenerate" aria-label="Regenerate response"><i class="bi bi-arrow-clockwise"></i></button><button class="message-action" type="button" data-message-action="up" title="Helpful" aria-label="Helpful"><i class="bi bi-hand-thumbs-up"></i></button><button class="message-action" type="button" data-message-action="down" title="Not helpful" aria-label="Not helpful"><i class="bi bi-hand-thumbs-down"></i></button>`;
    body.append(actions);
  }
  wrapper.append(avatar, body);
  return wrapper;
}

function renderConversation({ scroll = true } = {}) {
  conversation.replaceChildren(...messages.map(renderMessage));
  if (scroll) scrollArea.scrollTop = scrollArea.scrollHeight;
}

function makeMessage(role, content, extra = {}) {
  return { id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, role, content, ...extra };
}

function setGenerating(value) {
  generating = value;
  sendButton.classList.toggle('stop-mode', value);
  sendButton.setAttribute('aria-label', value ? 'Stop generating' : 'Send message');
  sendButton.title = value ? 'Stop generating' : 'Send message';
  sendButton.innerHTML = value ? '<i class="bi bi-stop-fill"></i>' : '<i class="bi bi-arrow-up"></i>';
}

function serializeFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read ' + file.name));
    reader.onload = () => resolve({
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      data: String(reader.result).split(',')[1] || '',
    });
    reader.readAsDataURL(file);
  });
}

async function generateAssistantReply(assistantMessage, prompt, history, files = []) {
  const controller = new AbortController();
  requestController = controller;
  setGenerating(true);
  try {
    const attachments = await Promise.all(files.map(serializeFile));
    const response = await api('/assistant/chat', {
      method: 'POST',
      signal: controller.signal,
      body: {
        messages: [...history, { role: 'user', content: prompt }],
        attachments,
        mode: activeModel,
        webSearch: document.getElementById('webSearchToggle').getAttribute('aria-pressed') === 'true',
      },
    });
    if (controller.signal.aborted) return;
    requestController = null;
    streamText(assistantMessage, response.reply);
  } catch (error) {
    if (controller.signal.aborted || error.name === 'AbortError') return;
    requestController = null;
    assistantMessage.streaming = false;
    assistantMessage.content = 'I couldn’t get a response from Gemini. ' + error.message;
    setGenerating(false);
    renderConversation();
    showToast(error.message || 'Assistant request failed');
  }
}

function streamText(message, text) {
  const pieces = text.match(/\S+\s*/g) || [text];
  let cursor = 0;
  message.streaming = true;
  setGenerating(true);
  renderConversation();
  streamTimer = window.setInterval(() => {
    if (cursor >= pieces.length) {
      stopStream(true);
      return;
    }
    message.content += pieces[cursor++];
    const article = [...conversation.children].find((item) => item.dataset.messageIndex === String(messages.indexOf(message)));
    const body = article?.querySelector('.message-body');
    if (body) {
      body.innerHTML = renderMarkdown(message.content, message.id) + '<span class="typing-caret" aria-label="Assistant is typing"></span>';
    }
    scrollArea.scrollTop = scrollArea.scrollHeight;
  }, 30);
}

function stopStream(finished = false) {
  if (requestController) requestController.abort();
  requestController = null;
  if (streamTimer) window.clearInterval(streamTimer);
  streamTimer = null;
  const active = messages.find((message) => message.streaming);
  if (active) {
    active.streaming = false;
    if (!finished && !active.content) active.content = 'Response stopped.';
  }
  setGenerating(false);
  if (active) renderConversation();
  if (finished) textarea.focus();
}

function sendMessage() {
  if (generating) { stopStream(); return; }
  const prompt = textarea.value.trim();
  if (!prompt && selectedFiles.length === 0) { textarea.focus(); return; }
  const files = [...selectedFiles];
  const history = messages.filter((message) => !message.streaming).slice(-12)
    .map(({ role, content }) => ({ role, content }));
  const basePrompt = prompt || 'Please review the attached file(s).';
  const visibleContent = basePrompt + (files.length ? '\n\nAttachments: ' + files.map((file) => file.name).join(', ') : '');
  messages.push(makeMessage('user', visibleContent, { attachments: files }));
  selectedFiles.length = 0;
  renderAttachments();
  textarea.value = '';
  resizeTextarea();
  const assistantMessage = makeMessage('assistant', '', { streaming: true });
  messages.push(assistantMessage);
  renderConversation();
  generateAssistantReply(assistantMessage, basePrompt, history, files);
}

function resizeTextarea() {
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
}

function renderAttachments() {
  attachmentList.replaceChildren();
  selectedFiles.forEach((file, index) => {
    const chip = document.createElement('div');
    chip.className = 'file-chip';
    const icon = document.createElement('i');
    icon.className = file.type.startsWith('image/') ? 'bi bi-image' : 'bi bi-file-earmark-text';
    const name = document.createElement('span');
    name.textContent = file.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove ${file.name}`);
    remove.innerHTML = '<i class="bi bi-x"></i>';
    remove.addEventListener('click', () => { selectedFiles.splice(index, 1); renderAttachments(); });
    chip.append(icon, name, remove);
    attachmentList.append(chip);
  });
}

function showToast(message) {
  const toast = document.getElementById('assistantToast');
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 1800);
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.append(helper);
    helper.select();
    document.execCommand('copy');
    helper.remove();
  }
  if (button) {
    const old = button.innerHTML;
    button.innerHTML = '<i class="bi bi-check2"></i><span>Copied</span>';
    button.classList.add('copied');
    window.setTimeout(() => { button.innerHTML = old; button.classList.remove('copied'); }, 1500);
  }
  showToast('Copied to clipboard');
}

function openModelMenu() {
  modelMenu.hidden = false;
  modelPicker.setAttribute('aria-expanded', 'true');
}

function closeModelMenu() {
  modelMenu.hidden = true;
  modelPicker.setAttribute('aria-expanded', 'false');
}

function setModel(model) {
  activeModel = model;
  document.getElementById('currentModel').textContent = model;
  modelMenu.querySelectorAll('[data-model]').forEach((button) => button.classList.toggle('selected', button.dataset.model === model));
  closeModelMenu();
  showToast(model + ' selected');
}

function toggleSidebar() {
  const isMobile = window.matchMedia('(max-width: 850px)').matches;
  const className = isMobile ? 'is-open' : 'is-collapsed';
  sidebar.classList.toggle(className);
  const isOpen = isMobile ? sidebar.classList.contains('is-open') : !sidebar.classList.contains('is-collapsed');
  document.getElementById('openSidebar').setAttribute('aria-expanded', String(isOpen));
}

function openPalette() {
  closeModelMenu();
  paletteBackdrop.hidden = false;
  paletteSearch.value = '';
  filterPalette('');
  window.setTimeout(() => paletteSearch.focus(), 30);
}

function closePalette() {
  paletteBackdrop.hidden = true;
  document.getElementById('openPalette').focus();
}

function filterPalette(query) {
  const items = [...paletteResults.querySelectorAll('button')];
  let visibleIndex = 0;
  items.forEach((item) => {
    const show = item.textContent.toLowerCase().includes(query.toLowerCase());
    item.hidden = !show;
    item.classList.toggle('selected', show && visibleIndex === 0);
    if (show) visibleIndex += 1;
  });
  paletteIndex = 0;
}

function runPaletteAction(action) {
  closePalette();
  if (action === 'new-chat' || action === 'clear-chat') {
    stopStream();
    selectedFiles.length = 0;
    renderAttachments();
    messages.splice(0, messages.length, makeMessage('assistant', 'A fresh conversation is ready. What would you like help with?'));
    renderConversation();
    textarea.focus();
  } else if (action === 'model') {
    openModelMenu();
  } else if (action === 'sidebar') {
    toggleSidebar();
  }
}

sendButton.addEventListener('click', sendMessage);
textarea.addEventListener('input', resizeTextarea);
textarea.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    sendMessage();
  }
});
document.getElementById('attachButton').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const known = new Set(selectedFiles.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
  for (const file of fileInput.files || []) {
    const key = `${file.name}:${file.size}:${file.lastModified}`;
    if (!known.has(key)) selectedFiles.push(file);
  }
  fileInput.value = '';
  renderAttachments();
});
for (const id of ['webSearchToggle', 'deepThinkToggle']) {
  document.getElementById(id).addEventListener('click', (event) => {
    const button = event.currentTarget;
    const active = button.getAttribute('aria-pressed') === 'true';
    button.setAttribute('aria-pressed', String(!active));
  });
}
modelPicker.addEventListener('click', () => modelMenu.hidden ? openModelMenu() : closeModelMenu());
modelMenu.addEventListener('click', (event) => {
  const choice = event.target.closest('[data-model]');
  if (choice) setModel(choice.dataset.model);
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('.model-picker-wrap')) closeModelMenu();
});
document.getElementById('openSidebar').addEventListener('click', toggleSidebar);
document.getElementById('closeSidebar').addEventListener('click', toggleSidebar);
document.getElementById('newChatButton').addEventListener('click', () => runPaletteAction('new-chat'));
document.getElementById('openPalette').addEventListener('click', openPalette);
paletteBackdrop.addEventListener('click', (event) => { if (event.target === paletteBackdrop) closePalette(); });
paletteSearch.addEventListener('input', () => filterPalette(paletteSearch.value));
paletteResults.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (button) runPaletteAction(button.dataset.action);
});
paletteSearch.addEventListener('keydown', (event) => {
  const visible = [...paletteResults.querySelectorAll('button:not([hidden])')];
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (visible.length === 0) return;
    event.preventDefault();
    paletteIndex = (paletteIndex + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
    visible.forEach((button, index) => button.classList.toggle('selected', index === paletteIndex));
  } else if (event.key === 'Enter' && visible[paletteIndex]) {
    visible[paletteIndex].click();
  }
});
document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    paletteBackdrop.hidden ? openPalette() : closePalette();
  } else if (event.key === 'Escape') {
    if (!paletteBackdrop.hidden) closePalette();
    else closeModelMenu();
  }
});
conversation.addEventListener('click', async (event) => {
  const codeButton = event.target.closest('[data-copy-code]');
  if (codeButton) {
    const message = messages.find((item) => item.id === codeButton.dataset.copyCode);
    const codeBlocks = [...(message?.content.matchAll(/```[^\n]*\n([\s\S]*?)```/g) || [])];
    const blockIndex = Number(codeButton.dataset.codeIndex);
    await copyText(codeBlocks[blockIndex]?.[1]?.trimEnd() || '', codeButton);
    return;
  }
  const actionButton = event.target.closest('[data-message-action]');
  if (!actionButton) return;
  const article = actionButton.closest('[data-message-index]');
  const message = messages[Number(article?.dataset.messageIndex)];
  const action = actionButton.dataset.messageAction;
  if (action === 'copy' && message) await copyText(messagePlainText(message));
  if (action === 'regenerate') {
    const userMessage = [...messages].reverse().find((item) => item.role === 'user');
    if (userMessage) {
      const userPrompt = userMessage.content.split('\n\nAttachments:')[0];
      const messageIndex = messages.indexOf(userMessage);
      const priorMessages = messages.slice(0, messageIndex).filter((item) => !item.streaming)
        .map(({ role, content }) => ({ role, content }));
      messages.splice(messageIndex + 1);
      const replacement = makeMessage('assistant', '', { streaming: true });
      messages.push(replacement);
      generateAssistantReply(replacement, userPrompt, priorMessages, userMessage.attachments || []);
    }
  }
  if (action === 'up' || action === 'down') {
    actionButton.classList.toggle('is-active');
    const opposite = actionButton.parentElement.querySelector(`[data-message-action="${action === 'up' ? 'down' : 'up'}"]`);
    opposite?.classList.remove('is-active');
    showToast(action === 'up' ? 'Thanks for the feedback' : 'Feedback noted');
  }
});
document.querySelectorAll('.history-item').forEach((item) => item.addEventListener('click', () => {
  document.querySelectorAll('.history-item').forEach((entry) => entry.classList.remove('active'));
  item.classList.add('active');
  showToast(`Opened “${item.querySelector('span').textContent}” preview`);
}));

messages.push(...openingMessages.map((message) => makeMessage(message.role, message.content)));
async function checkAssistantStatus() {
  const indicator = document.getElementById('assistantStatus');
  if (!indicator) return;
  try {
    const status = await api('/assistant/status');
    indicator.innerHTML = status.configured
      ? '<span></span> Gemini configured'
      : '<span></span> Assistant not configured';
    indicator.classList.toggle('is-offline', !status.configured);
  } catch {
    indicator.innerHTML = '<span></span> Assistant unavailable';
    indicator.classList.add('is-offline');
  }
}
checkAssistantStatus();
modelMenu.querySelector(`[data-model="${activeModel}"]`)?.classList.add('selected');
renderConversation();

async function loadCounterContext() {
  const deviceList = document.getElementById('contextDevices');
  const deviceCaption = document.getElementById('contextDeviceCaption');
  const pendingJobs = document.getElementById('contextPendingJobs');
  const salesToday = document.getElementById('contextSalesToday');
  const updated = document.getElementById('contextUpdated');
  if (!deviceList) return;

  const [devicesResult, jobsResult, salesResult] = await Promise.allSettled([
    api('/devices'),
    api('/print-jobs?status=unbilled'),
    api('/reports/my-day'),
  ]);

  if (devicesResult.status === 'fulfilled') {
    const devices = Array.isArray(devicesResult.value.devices) ? devicesResult.value.devices : [];
    deviceCaption.textContent = user.role === 'admin' ? 'Across all branches' : 'At your assigned branch';
    if (!devices.length) {
      deviceList.innerHTML = '<div class="context-empty"><i class="bi bi-printer"></i><span>No devices reported yet</span></div>';
    } else {
      deviceList.innerHTML = devices.slice(0, 5).map((device) => {
        const name = escapeHtml(device.device_name || (device.device_kind === 'scanner' ? 'Scanner' : 'Printer'));
        const state = device.device_kind === 'scanner' ? 'Detected' : device.is_online === true ? 'Online' : device.is_online === false ? 'Offline' : 'No status';
        const statusClass = state === 'Online' || state === 'Detected' ? 'online' : state === 'Offline' ? 'offline' : 'unknown';
        const kind = device.device_kind === 'scanner' ? 'Scanner' : 'Printer';
        return `<div class="context-device"><span class="context-device-copy"><strong>${name}</strong><small>${kind}</small></span><span class="context-status ${statusClass}"><i></i>${state}</span></div>`;
      }).join('') + (devices.length > 5 ? `<div class="context-more">+${devices.length - 5} more device(s)</div>` : '');
    }
  } else {
    deviceCaption.textContent = 'Device status unavailable';
    deviceList.innerHTML = '<div class="context-empty">Could not load device status.</div>';
  }

  if (jobsResult.status === 'fulfilled') {
    pendingJobs.textContent = (jobsResult.value.jobs || []).length.toLocaleString('en-KE');
  } else {
    pendingJobs.textContent = 'Unavailable';
  }

  if (salesResult.status === 'fulfilled') {
    salesToday.textContent = money(salesResult.value.totals?.revenue || 0);
  } else {
    salesToday.textContent = 'Unavailable';
  }

  updated.textContent = `Updated ${new Intl.DateTimeFormat('en-KE', { hour: '2-digit', minute: '2-digit' }).format(new Date())}`;
}

document.getElementById('refreshContext')?.addEventListener('click', loadCounterContext);
loadCounterContext();
window.setInterval(loadCounterContext, 30_000);
