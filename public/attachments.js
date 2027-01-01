import { attachmentNames } from './attachment-names.js';
import { MiB, batchMiB, defaultVideoMiB } from './upload-limits.js';
import { t, tf } from './i18n.js';

const attachmentsByForm = new WeakMap();
export const stagedAttachments = form => [...(attachmentsByForm.get(form)?.files??[])];

// Fields where a paste inserts text, so copied text is not replaced by an image the clipboard also holds.
const textEntry = target => target?.closest?.('textarea, [contenteditable]:not([contenteditable="false"]), input:not([type]), input[type="text"], input[type="search"], input[type="url"], input[type="email"], input[type="tel"], input[type="number"], input[type="password"]');

// Some browsers expose pasted screenshots only as DataTransferItems. Prefer
// the FileList when both are populated so each file is inserted once.
export function clipboardFiles(data) {
  if (data.files?.length) return data.files;
  return Array.from(data.items || []).filter(item => item.kind === 'file').map(item => item.getAsFile()).filter(Boolean);
}

export function pasteAttachments(event) {
  if (event.defaultPrevented || !event.clipboardData) return;
  // Copying from Excel or Word puts both the text and a picture of it on the clipboard. Pasting into a
  // text field keeps the text. Screenshots and a browser's Copy image carry no plain text, so they attach.
  if (textEntry(event.target) && Array.from(event.clipboardData.types || []).includes('text/plain')) return;
  const dialog = Array.from(document.querySelectorAll('dialog[open]')).at(-1);
  const form = dialog
    ? dialog.querySelector('.attachment-drop input')?.form
    : event.target.closest?.('form');
  const picker = form?.querySelector('.attachment-drop input');
  if (!picker || picker.disabled || picker.closest('[hidden]')) return;
  const incoming = clipboardFiles(event.clipboardData);
  const selection=attachmentsByForm.get(form);
  if (!incoming.length || !selection) return;
  event.preventDefault();
  selection.addFiles(incoming);
}

const videoTypes = ['video/mp4', 'video/webm'];

export function attachmentField(videoMiB = defaultVideoMiB, helpId = 'attachment-help') { return `<fieldset class="attachments">
  <legend>${t('Attachments')} <small>${t('Optional')}</small></legend>
  <label class="attachment-drop">
    <input type="file" multiple aria-label="${t('Choose attachments')}" aria-describedby="${helpId}">
    <span>${t('Drop files here or choose files')}</span> <kbd>Ctrl / ⌘ + V</kbd>
  </label>
  <p id="${helpId}" class="help">${tf('Up to 10 files, {batch} MB combined. Files and images up to 5 MB each. MP4 or WebM videos up to {video} MB each.',{batch:batchMiB(videoMiB),video:videoMiB})}</p>
  <p class="attachment-error" data-message="error" role="alert"></p>
  <ul aria-label="${t('Selected attachments')}" class="attachment-list"></ul>
  <span class="attachment-count" role="status"></span>
  <div class="upload-progress" hidden>
    <div class="upload-caption"><span role="status"></span><span data-percent aria-hidden="true"></span></div>
    <progress max="100" aria-label="${t('Uploading attachments…')}"></progress>
  </div>
</fieldset>`; }

export function selectionError(files, videoMiB = defaultVideoMiB, isVideo = type=>videoTypes.includes(type)) {
  if (files.length > 10) return t('Choose up to 10 files per upload.');
  for (const file of files) {
    if (!file.size) return tf('{name} is empty.', {name:file.name});

    const limit = isVideo(file.type) ? videoMiB : 5;
    if (file.size > limit * MiB) return tf('{name} exceeds the {limit} MB limit.', {name:file.name,limit});
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > batchMiB(videoMiB) * MiB) return tf('Attachments exceed {limit} MB combined.', {limit:batchMiB(videoMiB)});
  return '';
}

export function enableAttachments(form, videoMiB = defaultVideoMiB, onChange = () => {}, existing = []) {
  const zone = form.querySelector('.attachment-drop');
  const picker = zone.querySelector('input');
  const list = form.querySelector('.attachment-list');
  const error = form.querySelector('.attachment-error');
  const count = form.querySelector('.attachment-count');
  const files = [];

  function updateCount() {
    count.textContent = tf(files.length === 1 ? '{count} attachment selected.' : '{count} attachments selected.', {count:files.length});
    onChange(files.length);
  }

  function appendFile(file) {
    const row = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = file.name;
    name.dataset.noI18n = '';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'text-btn';
    remove.textContent = t('Remove');
    remove.setAttribute('aria-label', tf('Remove {name}', {name:file.name}));
    remove.addEventListener('click', () => {
      const index = Array.from(list.children).indexOf(row);
      files.splice(index, 1);
      row.remove();
      error.textContent = '';
      updateCount();
      (list.children[Math.min(index, files.length - 1)]?.querySelector('button') || picker).focus();
    });
    row.append(name, remove);
    if (file.type.startsWith('image/')) {
      const preview = document.createElement('img');
      preview.alt = '';
      const opener = document.createElement('button');
      opener.type = 'button';
      opener.className = 'attachment-preview';
      opener.dataset.action = 'preview-attachment';
      opener.setAttribute('aria-haspopup', 'dialog');
      opener.setAttribute('aria-label', file.name);
      opener.append(preview);
      preview.addEventListener('error', () => opener.remove(), {once:true});
      const reader = new window.FileReader();
      reader.addEventListener('load', () => {
        preview.src = reader.result;
        row.append(opener);
      }, {once:true});
      reader.readAsDataURL(file);
    }
    list.append(row);
    files.push(file);
  }

  function addFiles(incoming) {
    if (picker.disabled || !incoming.length) return;
    const problem = selectionError([...files, ...incoming], videoMiB);
    error.textContent = problem ? tf('No files added. {problem}', {problem}) : '';
    if (problem) return;
    const reserveName = attachmentNames([...existing, ...files]);
    for (const file of incoming) {
      const name = reserveName(file.name);
      appendFile(name === file.name ? file : new window.File([file], name, {
        type: file.type, lastModified: file.lastModified,
      }));
    }
    updateCount();
  }

  attachmentsByForm.set(form,{files,addFiles});
  picker.addEventListener('change', () => {
    addFiles(picker.files);
    picker.value = '';
  });
  for (const type of ['dragenter', 'dragover']) {
    zone.addEventListener(type, event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      zone.classList.add('dragging');
    });
  }
  zone.addEventListener('dragleave', event => {
    if (!zone.contains(event.relatedTarget)) zone.classList.remove('dragging');
  });
  zone.addEventListener('drop', event => {
    event.preventDefault();
    zone.classList.remove('dragging');
    addFiles(event.dataTransfer.files);
  });
  form.addEventListener('formdata', event => {
    if (!zone.closest('[hidden]')) for (const file of files) event.formData.append('files', file);
  });
  onChange(0);
  return addFiles;
}

// XMLHttpRequest exposes byte progress for the complete multipart request.
export async function uploadAttachments(url, method, body, form) {
  const panel = form.querySelector('.upload-progress');
  const bar = panel.querySelector('progress');
  const status = panel.querySelector('[role="status"]');
  const percent = panel.querySelector('[data-percent]');
  const controls = [...form.querySelectorAll('input:enabled,select:enabled,textarea:enabled,button:enabled')];
  const uploading = t('Uploading attachments…');
  panel.hidden = false;
  status.textContent = uploading;
  bar.setAttribute('aria-label', uploading);
  bar.removeAttribute('value');
  percent.textContent = '';
  form.querySelector('.form-error').hidden = true;
  for (const control of controls) control.disabled = true;
  try {
    return await new Promise((resolve, reject) => {
      const xhr = new window.XMLHttpRequest();
      xhr.upload.onprogress = event => {
        if (!event.lengthComputable || !event.total) return;
        bar.value = Math.floor(100 * event.loaded / event.total);
        percent.textContent = bar.value + '%';
      };
      xhr.upload.onload = () => {
        const saving = t('Saving ticket…');
        status.textContent = saving;
        bar.setAttribute('aria-label', saving);
        bar.removeAttribute('value');
        percent.textContent = '';
      };
      xhr.onload = () => resolve(new Response(xhr.responseText || null, {status:xhr.status}));
      xhr.onerror = xhr.onabort = () => reject(new Error('Upload interrupted. Check your connection and try again.'));
      xhr.open(method, url);
      xhr.send(body);
    });
  } finally {
    panel.hidden = true;
    for (const control of controls) control.disabled = false;
  }
}
