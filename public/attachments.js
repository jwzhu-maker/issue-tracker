import { MiB, batchMiB, defaultVideoMiB } from './upload-limits.js';

const videoTypes = ['video/mp4', 'video/webm'];

export const attachmentField = `<fieldset class="attachments">
  <legend>Attachments <small>Optional</small></legend>
  <label class="attachment-drop">
    <input type="file" multiple aria-label="Choose attachments" aria-describedby="attachment-help">
    <span>Drop files here or <strong>choose files</strong></span>
  </label>
  <p id="attachment-help" class="help">Up to 10 files, <span data-batch-limit>24</span> MB combined. Files and images up to 5 MB each. MP4 or WebM videos up to <span data-video-limit>20</span> MB each.</p>
  <p class="attachment-error" role="alert"></p>
  <ul aria-label="Selected attachments" class="attachment-list"></ul>
  <span class="attachment-count" role="status"></span>
</fieldset>`;

export function selectionError(files, videoMiB = defaultVideoMiB) {
  if (files.length > 10) return 'Choose up to 10 files per upload.';
  for (const file of files) {
    if (!file.size) return file.name + ' is empty.';

    const limit = videoTypes.includes(file.type) ? videoMiB : 5;
    if (file.size > limit * MiB) return file.name + ' exceeds the ' + limit + ' MB limit.';
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > batchMiB(videoMiB) * MiB) return 'Attachments exceed ' + batchMiB(videoMiB) + ' MB combined.';
  return '';
}

export function enableAttachments(form, videoMiB = defaultVideoMiB, onChange = () => {}) {
  form.querySelector('[data-video-limit]').textContent = videoMiB;
  form.querySelector('[data-batch-limit]').textContent = batchMiB(videoMiB);
  const zone = form.querySelector('.attachment-drop');
  const picker = zone.querySelector('input');
  const list = form.querySelector('.attachment-list');
  const error = form.querySelector('.attachment-error');
  const count = form.querySelector('.attachment-count');
  let files = [];

  function renderFiles() {
    list.replaceChildren();
    count.textContent = files.length + (files.length === 1 ? ' attachment selected.' : ' attachments selected.');
    files.forEach((file, index) => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = file.name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'text-btn';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove ' + file.name);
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
    error.textContent = problem ? 'No files added. ' + problem : '';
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
