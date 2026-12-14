import { initPage } from './layout.js';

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

const openingMessages = [
  {
    role: 'assistant',
    content: 'Good morning! I can help you think through counter workflows, printer setup, and simple business reports. What would you like to work on?',
  },
  {
    role: 'user',
    content: 'Help me make a quick checklist for handling a customer print job.',
  },
  {
    role: 'assistant',
    content: '## A simple print-job checklist\n\n1. **Confirm the file** and ask which pages the customer needs.\n2. **Choose the printer** and confirm black-and-white or colour.\n3. **Confirm copies and price** before sending the job.\n4. **Check the output** and hand it over with the receipt.\n\nFor example, a 6-page black-and-white job at KSh 10 per page is **KSh 60**.\n\n```js\nfunction calculatePrintPrice(pages, ratePerPage) {\n  return Math.max(0, pages) * Math.max(0, ratePerPage);\n}\n\nconst total = calculatePrintPrice(6, 10);\nconsole.log(`Total: KSh ${total}`);\n```\n\nKeep the customer’s file private and remove temporary copies when the job is complete.',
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

function responseFor(prompt, attachmentCount = selectedFiles.length) {
  const options = [];
  if (document.getElementById('webSearchToggle').getAttribute('aria-pressed') === 'true') options.push('Web search is selected');
  if (document.getElementById('deepThinkToggle').getAttribute('aria-pressed') === 'true') options.push('Deep think is selected');
  if (attachmentCount) options.push(`${attachmentCount} attachment${attachmentCount === 1 ? '' : 's'} included`);
  const intro = options.length ? `${options.join(' · ')}. ` : '';
  const trimmed = prompt.trim();
  if (/price|cost|page|print/i.test(trimmed)) {
    return [
      `${intro}Here is a practical way to handle that print request:`,
      '',
      '1. Confirm the **page range**, colour setting, and number of copies.',
      '2. Choose the matching printer and rate.',
      '3. Show the calculated total before printing.',
      '',
      '```js',
      'function quotePrint(pages, copies, rate) {',
      '  return pages * copies * rate;',
      '}',
      '',
      'quotePrint(6, 1, 10); // KSh 60',
      '```',
      '',
      'This is a local interface preview. A live assistant response will need a backend connection.',
    ].join('\n');
  }
  return `${intro}I’ve got your message: “${trimmed}”\n\nI can help turn that into a clear next step. In a live version, AegisFlow would send this message to its assistant service and stream the response back here. For now, this response is generated locally to demonstrate the chat interface.`;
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
  if (streamTimer) window.clearInterval(streamTimer);
  streamTimer = null;
  const active = messages.find((message) => message.streaming);
  if (active) active.streaming = false;
  setGenerating(false);
  if (active) renderConversation();
  if (finished) textarea.focus();
}

function sendMessage() {
  if (generating) { stopStream(); return; }
  const prompt = textarea.value.trim();
  if (!prompt && selectedFiles.length === 0) { textarea.focus(); return; }
  const attachmentCount = selectedFiles.length;
  const fileNote = selectedFiles.length ? `\n\nAttachments: ${selectedFiles.map((file) => file.name).join(', ')}` : '';
  messages.push(makeMessage('user', `${prompt || 'Please review these attachments.'}${fileNote}`));
  selectedFiles.length = 0;
  renderAttachments();
  textarea.value = '';
  resizeTextarea();
  const assistantMessage = makeMessage('assistant', '', { streaming: true });
  messages.push(assistantMessage);
  renderConversation();
  streamText(assistantMessage, responseFor(prompt || 'Review attached files', attachmentCount));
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
  showToast(`${model} selected for this preview`);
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
      messages.splice(messageIndex + 1);
      const replacement = makeMessage('assistant', '', { streaming: true });
      messages.push(replacement);
      streamText(replacement, responseFor(userPrompt));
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
modelMenu.querySelector(`[data-model="${activeModel}"]`)?.classList.add('selected');
renderConversation();
