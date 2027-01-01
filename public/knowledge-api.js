import {importLimitMessage,pageKinds} from './knowledge-model.js';

// This reference is static. Opening it must never fetch a page or a sharing token.
export const knowledgeApiReference=`<details class="kb-api">
  <summary>Knowledge API</summary>
  <p>Use the same project token as for issues. New pages are team-only.</p>
  <dl>
    <dt>GET /api/knowledge</dt>
    <dd>Filter by q, folder, kind or archived=1. Use next as offset until next is null.</dd>
    <dt>GET /api/knowledge/{id}</dt>
    <dd>Read the Markdown body and current version.</dd>
    <dt>POST /api/knowledge</dt>
    <dd>Send title and body. The response includes id and version.</dd>
    <dd><pre>{
  "title": "Checkout",
  "kind": "module",
  "folder": "Product",
  "body": "See [Issue 15](?issue=15)."
}</pre><code dir="ltr">kind: ${Object.keys(pageKinds).join(', ')}</code></dd>
    <dd>Administrators can send visibility as admins or members. Limiting a page to admins revokes its public link.</dd>
    <dt>PATCH /api/knowledge/{id}</dt>
    <dd>Send version and the changed fields. For public edits include shared=true. On HTTP 409, reload and compare before retrying.</dd>
    <dd>To archive or reopen, send only version and archived. Archiving revokes the public link.</dd>
    <dt>GET /api/knowledge/{id}/versions</dt>
    <dt>GET /api/knowledge/{id}/versions/{version}</dt>
    <dd>List previous versions or read a snapshot.</dd>
  </dl>
  <h3>Article activity</h3>
  <dl>
    <dt>GET /api/knowledge/{id}/comments</dt>
    <dd>Use next as before to load older comments.</dd>
    <dt>GET /api/knowledge/{id}/comments?parentId={commentId}</dt>
    <dd>Use parentId to reply to a comment or list its direct replies.</dd>
    <dt>POST /api/knowledge/{id}/comments</dt>
    <dd><code>{"version":1,"comment":"Check this step."}</code></dd>
    <dd><code>{"version":1,"parentId":"0123456789abcdef0123456789abcdef","comment":"Confirmed on mobile."}</code></dd>
    <dd><code>{"version":1,"comment":"Is this resolved?","anchor":{"start":4,"quote":"Issue 15"}}</code></dd>
    <dt>DELETE /api/knowledge/{id}/comments/{commentId}</dt>
    <dd><code>{"version":1}</code></dd>
    <dt>PATCH /api/knowledge/{id}/readership</dt>
    <dd><code>{"version":1,"read":true}</code></dd>
    <dt>PATCH /api/knowledge/{id}/labels</dt>
    <dd><code>{"version":1,"label":"Mobile","active":true}</code></dd>
    <dt>PATCH /api/knowledge/{id}/reactions</dt>
    <dd><code>{"version":1,"reaction":"like","active":true}</code></dd>
  </dl>
  <h3>Knowledge notifications</h3>
  <dl>
    <dt>GET /api/knowledge/notifications</dt>
    <dd>Use count=1 for the unread count or pass next as before to load older notifications.</dd>
    <dt>GET /api/knowledge/{id}/comments?notification={notificationId}</dt>
    <dd>Read the selected message and its parent comments.</dd>
    <dt>PATCH /api/knowledge/notifications</dt>
    <dd>Use id to mark one notification as read or through to include all earlier notifications.</dd>
    <dd><code>{"id":42}</code></dd>
    <dd><code>{"through":42}</code></dd>
  </dl>
  <h3>Linked issues</h3>
  <dl>
    <dt>GET /api/knowledge/{id}/issues</dt>
    <dt>GET /api/knowledge?issue=15</dt>
    <dd>Link an issue in a page or a page in an issue description or comment. Both lists update automatically.</dd>
    <dd><pre>[Issue 15](?issue=15)
[Checkout](?knowledge=0123456789abcdef0123456789abcdef)
[Knowledge](?knowledge=all)</pre></dd>
  </dl>
  <h3>Share</h3>
  <dl>
    <dt>GET /api/knowledge/{id}/share</dt>
    <dt>PATCH /api/knowledge/{id}/share</dt>
    <dd>Check manage before changing access. Use all instead of the page ID for the library.</dd>
    <dd>Only pages shared with anyone appear here. Private pages stay hidden.</dd>
    <dd>Use the current page version to publish. Omit version for the library. To revoke access, send the current link token.</dd>
    <dd><pre>{"audience":"anyone","token":null,"version":1}
{"audience":"team","token":"CURRENT_LINK_TOKEN"}</pre></dd>
    <dt>POST /api/knowledge/resolve-share</dt>
    <dd>Resolve a public link to a page or library in your project.</dd>
    <dt>POST /api/v2/shared-knowledge</dt>
    <dd>For anonymous reading, send the public link fragment as token without credentials. Keep link tokens out of logs.</dd>
    <dd><code dir="ltr">{"token":"PUBLIC_LINK_TOKEN"}</code></dd>
  </dl>
  <h3>Import and export</h3>
  <dl>
    <dt>POST /api/knowledge/import</dt>
    <dd>Send pages as JSON. Generate a new requestId of 32 lowercase hexadecimal characters per batch. Retry with the same ID and content.</dd>
    <dd>${importLimitMessage}</dd>
    <dd><pre>{
  "requestId": "0123456789abcdef0123456789abcdef",
  "pages": [{"title":"Checkout","body":"Release notes"}]
}</pre></dd>
    <dd>Word, Excel, PowerPoint and PDF conversion runs in the browser. Use Import and Export in Knowledge for files.</dd>
  </dl>
</details>`;
