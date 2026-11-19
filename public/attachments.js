import { MiB, batchMiB, defaultVideoMiB } from './upload-limits.js';
import { t, tf } from './i18n.js';

const videoTypes = ['video/mp4', 'video/webm'];

export function attachmentField(videoMiB = defaultVideoMiB) { return `<fieldset class="attachments">
  <legend>${t('Attachments')} <small>${t('Optional')}</small></legend>
  <label class="attachment-drop">
    <input type="file" multiple aria-label="${t('Choose attachments')}" aria-describedby="attachment-help">
    <span>${t('Drop files here or choose files')}</span>
  </label>
  <p id="attachment-help" class="help">${tf('Up to 10 files, {batch} MB combined. Files and images up to 5 MB each. MP4 or WebM videos up to {video} MB each.',{batch:batchMiB(videoMiB),video:videoMiB})}</p>
  <p class="attachment-error" role="alert"></p>
  <ul aria-label="${t('Selected attachments')}" class="attachment-list"></ul>
  <span class="attachment-count" role="status"></span>
</fieldset>`; }

export function selectionError(files, videoMiB = defaultVideoMiB) {
  if (files.length > 10) return t('Choose up to 10 files per upload.');
  for (const file of files) {
    if (!file.size) return tf('{name} is empty.', {name:file.name});

    const limit = videoTypes.includes(file.type) ? videoMiB : 5;
    if (file.size > limit * MiB) return tf('{name} exceeds the {limit} MB limit.', {name:file.name,limit});
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > batchMiB(videoMiB) * MiB) return tf('Attachments exceed {limit} MB combined.', {limit:batchMiB(videoMiB)});
  return '';
}

export function enableAttachments(form, videoMiB = defaultVideoMiB, onChange = () => {}) {
  const zone = form.querySelector('.attachment-drop');
  const picker = zone.querySelector('input');
  const list = form.querySelector('.attachment-list');
  const error = form.querySelector('.attachment-error');
  const count = form.querySelector('.attachment-count');
  let files = [];

  function renderFiles() {
    list.replaceChildren();
    count.textContent = tf(files.length === 1 ? '{count} attachment selected.' : '{count} attachments selected.', {count:files.length});
    files.forEach((file, index) => {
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
        files.splice(index, 1);
        error.textContent = '';
        renderFiles();
        (list.children[Math.min(index, files.length - 1)]?.querySelector('button') || picker).focus();
      });
      row.append(name, remove);
      list.append(row);
    });
    onChange(files.length);
  }

  function addFiles(incoming) {
    if (!incoming.length) return;
    const next = [...files, ...incoming];
    const problem = selectionError(next, videoMiB);
    error.textContent = problem ? tf('No files added. {problem}', {problem}) : '';
    if (problem) return;
    files = next;
    renderFiles();
  }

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
}
