import { blob, integer, text, sqliteTable, foreignKey, index, primaryKey, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
const id = () => integer('id').primaryKey({autoIncrement:true});
const workspace = () => text('workspace').notNull().default('uat');
export const workspaces = sqliteTable('workspaces', {
  issueRevision:integer('issue_revision').notNull().default(0),
  code:text('code').primaryKey(), currentCode:text('current_code'), name:text('name').notNull(), created:integer('created').notNull()
});
export const workspaceLifecycle = sqliteTable('workspace_lifecycle', {
  id:id(), workspace:text('workspace').notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
  activityAt:integer('activity_at').notNull(), checkAt:integer('check_at').notNull(),
  warnedAt:integer('warned_at'), deleteAt:integer('delete_at'),
},t=>[uniqueIndex('workspace_lifecycle_workspace').on(t.workspace),index('workspace_lifecycle_due').on(t.checkAt)]);
export const workspaceCodes = sqliteTable('workspace_codes', {
  code:text('code').primaryKey(),
  workspace:text('workspace').notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
});
export const users = sqliteTable('users', {
  knowledgeMail:integer('knowledge_mail'),
  issueMail:text('issue_mail'), digestZone:text('digest_zone').notNull().default('UTC'),
  digestHour:integer('digest_hour').notNull().default(9), digestDay:text('digest_day'),
  digestRetry:integer('digest_retry').notNull().default(0),
  id:id(), workspace:workspace(), pending:integer('pending').notNull().default(0), verificationHash:text('verification_hash'), name:text('name').notNull(), email:text('email').notNull(), password:text('password').notNull(), salt:text('salt').notNull(), role:text('role').notNull(),
  // 1 marks the project's first administrator. Only an accepted handover moves it to another account.
  firstAdmin:integer('first_admin').notNull().default(0),
  assignmentRoles:text('assignment_roles', {mode:'json'}).$type<string[]>().notNull().default([]), blocked:integer('blocked').notNull().default(0), locale:text('locale'), created:integer('created').notNull()
},t=>[
  uniqueIndex('workspace_users_name').on(t.workspace,sql`${t.name} COLLATE NOCASE`),
  uniqueIndex('workspace_users_email').on(t.workspace,t.email),
  // Preserve the existing uniqueness rule while indexing case-insensitive sign-ins.
  index('workspace_users_email_nocase').on(t.workspace,sql`${t.email} COLLATE NOCASE`),
  index('pending_request_expiry').on(t.pending,t.created).where(sql`pending=1 OR pending=3`),
  uniqueIndex('workspace_first_admin').on(t.workspace).where(sql`first_admin=1`),
]);
// A first administrator's unanswered request to hand over the role. Accepting it swaps both roles.
export const adminHandovers=sqliteTable('admin_handovers',{
  workspace:text('workspace').primaryKey().notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
  fromUser:integer('from_user').notNull().references(()=>users.id,{onDelete:'cascade'}),
  toUser:integer('to_user').notNull().references(()=>users.id,{onDelete:'cascade'}),
  created:integer('created').notNull(),
},t=>[index('admin_handovers_from').on(t.fromUser),index('admin_handovers_to').on(t.toUser)]);
export const adminMfa=sqliteTable('admin_mfa',{
  userId:integer('user_id').primaryKey().notNull().references(()=>users.id,{onDelete:'cascade'}),
  secret:text('secret').notNull(), lastStep:integer('last_step').notNull(),
  // Bit 0 marks last_step-1 as used, bit 1 marks last_step-2.
  recentSteps:integer('recent_steps').notNull().default(0),
});
export const adminMfaRecovery=sqliteTable('admin_mfa_recovery',{
  userId:integer('user_id').notNull().references(()=>adminMfa.userId,{onDelete:'cascade'}),
  codeHash:text('code_hash').notNull(),
},t=>[primaryKey({columns:[t.userId,t.codeHash]})]);
export const deadlineEmails=sqliteTable('deadline_emails',{
  userId:integer('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
  deadline:text('deadline').notNull(), days:integer('days').notNull(),
  retryAt:integer('retry_at'),
},t=>[primaryKey({columns:[t.userId,t.deadline,t.days]}),index('deadline_emails_retry').on(t.retryAt)]);
export const reporterFixDays=sqliteTable('reporter_fix_days',{
  reporterId:integer('reporter_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
  day:text('day').notNull(), fixedCount:integer('fixed_count').notNull(),
  seenCount:integer('seen_count').notNull().default(0), retryAt:integer('retry_at'),
},t=>[primaryKey({columns:[t.reporterId,t.day]}),index('reporter_fix_days_retry').on(t.retryAt)]);
export const sessions=sqliteTable('sessions',{token:text('token').primaryKey(),user_id:integer('user_id').notNull().references(()=>users.id),expires:integer('expires').notNull(),kind:text('kind').notNull().default('api'),client:text('client'),os:text('os'),login_ip:text('login_ip'),last_seen:integer('last_seen')},t=>[index('sessions_expiry').on(t.expires),index('sessions_user').on(t.user_id)]);
export const apiTokens=sqliteTable('api_tokens',{
  id:id(),user_id:integer('user_id').notNull().references(()=>users.id),name:text('name').notNull(),token:text('token').notNull(),created:integer('created').notNull(),expires:integer('expires').notNull(),last_used:integer('last_used')
},t=>[uniqueIndex('api_tokens_token').on(t.token),index('api_tokens_user').on(t.user_id),index('api_tokens_expiry').on(t.expires)]);
export const attempts=sqliteTable('attempts',{bucket:text('bucket').primaryKey(),total:integer('total').notNull(),expires:integer('expires').notNull()},t=>[index('attempts_expiry').on(t.expires)]);
export const issues=sqliteTable('issues',{id:id(),assignedAt:integer('assigned_at'),workspace:workspace(),number:integer('number'),assignee_id:integer('assignee_id').references(()=>users.id),due_date:text('due_date'),due_time:text('due_time'),feedback_contact:text('feedback_contact'),feedback_retry_at:integer('feedback_retry_at'),feedback_started:integer('feedback_started'),feedback_uncertain:integer('feedback_uncertain'),web_commit:text('web_commit'),api_commit:text('api_commit'),fixed_in_build_version:text('fixed_in_build_version'),build_version:text('build_version'),ref:text('ref').notNull().unique(),requestHash:text('request_hash'),title:text('title').notNull(),description:text('description').notNull(),priority:text('priority').notNull(),area:text('area').notNull(),status:text('status').notNull(),reporter_id:integer('reporter_id').notNull().references(()=>users.id),created:integer('created').notNull(),updated:integer('updated').notNull(),version:integer('version').notNull()},t=>[uniqueIndex('workspace_issue_number').on(t.workspace,t.number),
  index('workspace_issue_created').on(t.workspace,t.created),index('workspace_issue_updated').on(t.workspace,t.updated),
  index('workspace_issue_due').on(t.workspace,t.due_date),index('workspace_issue_status').on(t.workspace,t.status),
  index('workspace_issue_area').on(t.workspace,t.area),
  index('feedback_delivery').on(t.feedback_retry_at).where(sql`feedback_retry_at > 0`),
  // Expiring a pending account checks all user references, including issue history.
  index('issues_reporter').on(t.reporter_id),
  index('issues_assignee').on(t.assignee_id).where(sql`assignee_id IS NOT NULL`)]);
export const events=sqliteTable('events',{id:id(),issue_id:integer('issue_id').notNull().references(()=>issues.id),actor_id:integer('actor_id').notNull().references(()=>users.id),kind:text('kind').notNull().default('status'),status:text('status').notNull(),comment:text('comment'),comment_version:integer('comment_version'),fixed_in_build_version:text('fixed_in_build_version'),created:integer('created').notNull(),version:integer('version').notNull()},t=>[
  index('events_issue').on(t.issue_id,t.version),index('events_comment').on(t.issue_id,t.comment_version,t.version).where(sql`comment_version IS NOT NULL`),index('events_actor').on(t.actor_id)]);
export const files=sqliteTable('files',{id:text('id').primaryKey(),event_version:integer('event_version').notNull().default(1),issue_id:integer('issue_id').notNull().references(()=>issues.id),name:text('name').notNull(),type:text('type').notNull(),size:integer('size').notNull(),bmp_scan_at:integer('bmp_scan_at').default(0),bmp_source_id:text('bmp_source_id')},t=>[index('files_issue').on(t.issue_id),
  index('files_bmp_scan').on(t.bmp_scan_at).where(sql`bmp_scan_at IS NOT NULL AND type NOT IN ('image/jpeg','image/png','image/webp','video/mp4','video/webm')`),
  uniqueIndex('files_bmp_source').on(t.bmp_source_id).where(sql`bmp_source_id IS NOT NULL`)]);
export const fileThumbnails=sqliteTable('file_thumbnails',{
  file_id:text('file_id').primaryKey().references(()=>files.id,{onDelete:'cascade'}),
  // Legacy previews are cleared after the R2 write succeeds.
  preview:blob('preview',{mode:'buffer'}),
  size_bytes:integer('size_bytes'),
  retry_at:integer('retry_at').notNull().default(0),
  // Render faults that may be transient, such as running out of memory, are retried a few times.
  failures:integer('failures').notNull().default(0),
},t=>[index('pending_thumbnails').on(t.retry_at).where(sql`size_bytes IS NULL OR preview IS NOT NULL`)]);

// Links between two issues of one project. The lower ID is always the source, so the primary key
// allows one link per pair. The kind says how the source relates to the target (public/issue-links.js).
export const issueLinks=sqliteTable('issue_links',{
  source:integer('source').notNull().references(()=>issues.id,{onDelete:'cascade'}),
  target:integer('target').notNull().references(()=>issues.id,{onDelete:'cascade'}),
  kind:text('kind').notNull(),
},t=>[primaryKey({columns:[t.source,t.target]}),index('issue_links_target').on(t.target)]);
// Filters, search text, order and layout a member saved for All issues. Only that member sees them.
export const issueViews=sqliteTable('issue_views',{
  id:id(),userId:integer('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
  name:text('name').notNull(),view:text('view').notNull(),
},t=>[uniqueIndex('issue_views_name').on(t.userId,sql`${t.name} COLLATE NOCASE`)]);

export const pendingUploads = sqliteTable('pending_uploads', {
  id:text('id').primaryKey(), workspace:text('workspace').notNull().references(()=>workspaces.code,{onDelete:'restrict'}),
  expires:integer('expires').notNull(),
},t=>[index('pending_uploads_expiry').on(t.expires),index('pending_uploads_workspace').on(t.workspace)]);
export const attachmentScan = sqliteTable('attachment_scan', {
  id:integer('id').primaryKey(), cursor:text('cursor').notNull().default(''), nextAt:integer('next_at').notNull().default(0),
});

export const workspaceLimits = sqliteTable('workspace_limits', {
  workspace: text('workspace').primaryKey(),
  issueLimit: integer('issue_limit'),
  deadline: text('deadline'),
  reporterDigestHour: integer('reporter_digest_hour').notNull().default(-1),
  unresolvedDays: integer('unresolved_days').notNull().default(30),
  requireReporterVerification: integer('require_reporter_verification').notNull().default(1),
  storageMiB: integer('storage_mib'),
  videoMiB: integer('video_mib').notNull().default(20),
  passwordMinLength: integer('password_min_length').notNull().default(10),
  passwordRequireUpper: integer('password_require_upper').notNull().default(0),
  passwordRequireLower: integer('password_require_lower').notNull().default(0),
  passwordRequireNumber: integer('password_require_number').notNull().default(0),
  passwordRequireSymbol: integer('password_require_symbol').notNull().default(0)
},t=>[index('workspace_limits_deadline').on(t.deadline)]);


export const workspaceVerifications = sqliteTable('workspace_verifications', {
  tokenHash: text('token_hash').primaryKey(),
  projectType: text('project_type').notNull().default('Software engineering'),
  workspace: text('workspace').notNull(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  expires: integer('expires').notNull()
},t=>[index('workspace_verifications_expiry').on(t.expires)]);


export const workspaceWorkAreas = sqliteTable('workspace_work_areas', {
  workspace: text('workspace').primaryKey(),
  projectType: text('project_type').notNull(),
  workAreas: text('work_areas', {mode:'json'}).$type<string[]>(),
  revision: integer('revision').notNull().default(0),
  // 1 turns on "the assignee fixes, the reporter closes" for status changes. Off by default.
  statuses: text('statuses'),
  resolutionLabel: text('resolution_label'),
  handoffRule: integer('handoff_rule').notNull().default(0),
});

const knowledgeFields=()=>({
  version:integer('version').notNull(),
  title:text('title').notNull(),
  folder:text('folder').notNull(),
  kind:text('kind').notNull(),
  body:text('body').notNull(),
  archived:integer('archived').notNull(),
  editorId:integer('editor_id').notNull().references(()=>users.id),
  updated:integer('updated').notNull(),
  visibility:text('visibility').notNull().default('members'),
});
export const knowledgePages=sqliteTable('knowledge_pages',{
  id:text('id').primaryKey().notNull(),
  workspace:text('workspace').notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
  authorId:integer('author_id').notNull().references(()=>users.id),
  created:integer('created').notNull(),
  ...knowledgeFields(),
},t=>[
  index('knowledge_recent').on(t.workspace,t.archived,t.updated,t.id),
  index('knowledge_folders').on(t.workspace,t.archived,t.folder),
  index('knowledge_author').on(t.authorId),index('knowledge_editor').on(t.editorId),
]);
export const knowledgeHistory=sqliteTable('knowledge_history',{
  pageId:text('page_id').notNull().references(()=>knowledgePages.id,{onDelete:'cascade'}),
  ...knowledgeFields(),
},t=>[primaryKey({columns:[t.pageId,t.version]}),index('knowledge_history_editor').on(t.editorId)]);

// Keep the two audiences separate. Opening a draft to the team must never
// publish the discussion (including quoted text) from its admins-only versions.
const knowledgeAudience=()=>({
  pageId:text('page_id').notNull().references(()=>knowledgePages.id,{onDelete:'cascade'}),
  visibility:text('visibility').notNull(),
});
export const knowledgeReaders=sqliteTable('knowledge_readers',{
  ...knowledgeAudience(),
  userId:integer('user_id').notNull().references(()=>users.id),
  readVersion:integer('read_version').notNull().default(0),
},t=>[primaryKey({columns:[t.pageId,t.visibility,t.userId]}),index('knowledge_reader').on(t.userId)]);
export const knowledgeLabels=sqliteTable('knowledge_labels',{
  ...knowledgeAudience(),
  key:text('key').notNull(),
  label:text('label').notNull(),
},t=>[primaryKey({columns:[t.pageId,t.visibility,t.key]})]);
export const knowledgeReactions=sqliteTable('knowledge_reactions',{
  ...knowledgeAudience(),
  reaction:text('reaction').notNull(),
  userId:integer('user_id').notNull().references(()=>users.id),
},t=>[primaryKey({columns:[t.pageId,t.visibility,t.reaction,t.userId]}),index('knowledge_reactor').on(t.userId)]);
export const knowledgeComments=sqliteTable('knowledge_comments',{
  ...knowledgeAudience(),
  id:text('id').notNull(),
  parentId:text('parent_id'),
  authorId:integer('author_id').notNull().references(()=>users.id),
  created:integer('created').notNull(),
  version:integer('version').notNull(),
  // A deleted message keeps its place only while it still has replies.
  comment:text('comment'),
  anchor:text('anchor'),
},t=>[
  primaryKey({columns:[t.pageId,t.visibility,t.id]}),
  foreignKey({columns:[t.pageId,t.visibility,t.parentId],foreignColumns:[t.pageId,t.visibility,t.id]}),
  index('knowledge_discussion').on(t.pageId,t.visibility,t.parentId,t.created,t.id),
  index('knowledge_comment_count').on(t.pageId,t.visibility).where(sql`comment IS NOT NULL`),
  index('knowledge_comment_author').on(t.authorId),
]);

// Notifications point to the live discussion. There is no private copy of the
// comment or its quote to keep in sync when visibility changes or text is erased.
export const knowledgeNotifications=sqliteTable('knowledge_notifications',{
  id:id(),
  recipientId:integer('recipient_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
  pageId:text('page_id').notNull(),
  visibility:text('visibility').notNull(),
  commentId:text('comment_id').notNull(),
  readAt:integer('read_at'),
},t=>[
  foreignKey({columns:[t.pageId,t.visibility,t.commentId],
    foreignColumns:[knowledgeComments.pageId,knowledgeComments.visibility,knowledgeComments.id]}).onDelete('cascade'),
  uniqueIndex('knowledge_notice_message').on(t.pageId,t.visibility,t.commentId),
  index('knowledge_notice_inbox').on(t.recipientId,t.id),
  index('knowledge_notice_unread').on(t.recipientId,t.id).where(sql`read_at IS NULL`),
]);

// The source is -1 for the page body, 0 for the issue description or the original
// comment version. Removing one mention must leave the other sources intact.
export const knowledgeLinks=sqliteTable('knowledge_links',{
  pageId:text('page_id').notNull().references(()=>knowledgePages.id,{onDelete:'cascade'}),
  issueId:integer('issue_id').notNull().references(()=>issues.id,{onDelete:'cascade'}),
  source:integer('source').notNull(),
},t=>[primaryKey({columns:[t.pageId,t.issueId,t.source]}),index('knowledge_issue').on(t.issueId,t.source)]);

// A null page_id grants access to an index of explicitly shared pages only.
// Public links are credentials. Project exports and restores never include them.
export const knowledgeShares=sqliteTable('knowledge_shares',{
  token:text('token').primaryKey(),
  workspace:text('workspace').notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
  pageId:text('page_id').references(()=>knowledgePages.id,{onDelete:'cascade'}),
  createdBy:integer('created_by').notNull().references(()=>users.id,{onDelete:'cascade'}),
  created:integer('created').notNull(),
},t=>[
  uniqueIndex('knowledge_shared_page').on(t.pageId),
  uniqueIndex('knowledge_shared_library').on(t.workspace).where(sql`page_id IS NULL`),
  index('knowledge_shared_workspace').on(t.workspace),
  index('knowledge_shared_creator').on(t.createdBy),
]);

export const projectReviews = sqliteTable('project_reviews', {
  id: id(),
  workspace: text('workspace').notNull(),
  fingerprint: text('fingerprint').notNull(),
  created: integer('created').notNull(),
  author: text('author').notNull(),
  context: text('context').notNull(),
  snapshot: text('snapshot').notNull(),
  report: text('report'),
}, t => [
  uniqueIndex('project_reviews_snapshot').on(t.workspace, t.fingerprint),
  index('project_reviews_history').on(t.workspace, t.id),
]);

export const projectExportRuns = sqliteTable('project_export_runs', {
  id:text('id').primaryKey(), workspace:text('workspace').notNull().unique(), expires:integer('expires').notNull(),
}, t=>[index('project_export_runs_expiry').on(t.expires)]);

export const projectExportRows = sqliteTable('project_export_rows', {
  runId:text('run_id').notNull().references(()=>projectExportRuns.id,{onDelete:'cascade'}),
  section:text('section').notNull(), sequence:integer('sequence').notNull(),
  payload:text('payload').notNull(), objectKey:text('object_key'),
}, t=>[primaryKey({columns:[t.runId,t.section,t.sequence]}),
  index('project_export_object').on(t.objectKey).where(sql`${t.objectKey} IS NOT NULL`)]);

export const digestSchedule = sqliteTable('digest_schedule', {
  job:text('job').primaryKey(), slot:integer('slot').notNull(), source:text('source').notNull(),
  finishedAt:integer('finished_at'),
});
// Provider snapshots double as durable refresh jobs. Only matched PRs retain metadata.
export const scmPulls=sqliteTable('scm_pulls',{
  id:id(),
  workspace:text('workspace').notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
  lifecycle:integer('lifecycle').notNull(),
  binding:text('binding').notNull(),
  external:text('external').notNull(),
  snapshot:text('snapshot'),
  verified:integer('verified'),
  due:integer('due').notNull(),
  lease:text('lease'), attempts:integer('attempts').notNull().default(0),
  sequence:integer('sequence').notNull().default(0),
  // Private workflow evidence is deliberately separate from the shared PR snapshot.
  head:text('head'), destination:text('destination'), mergedCommit:text('merged_commit'),
  mergedAt:integer('merged_at'), requested:integer('requested'),
},t=>[
  uniqueIndex('scm_identity').on(t.lifecycle,t.binding,t.external),
  index('scm_due').on(t.due),
  index('scm_commit').on(t.binding,t.head),
  index('scm_merged_commit').on(t.binding,t.mergedCommit),
]);
export const scmLinks=sqliteTable('scm_links',{
  issue:integer('issue').notNull().references(()=>issues.id,{onDelete:'cascade'}),
  pull:integer('pull').notNull().references(()=>scmPulls.id,{onDelete:'cascade'}),
  code:text('code').notNull(),
},t=>[
  primaryKey({columns:[t.issue,t.pull,t.code]}),
  index('scm_reverse').on(t.pull),
]);

// Only the current source revision is kept. Each capability has a separate
// lease and retry window so a checks outage cannot block links or reviews.
export const scmSignals=sqliteTable('scm_signals',{
  pull:integer('pull').notNull().references(()=>scmPulls.id,{onDelete:'cascade'}),
  kind:text('kind').notNull(),
  source:text('source'),
  summary:text('summary'),
  verified:integer('verified'),
  error:text('error'),
  attempts:integer('attempts').notNull().default(0),
  due:integer('due'),
  lease:text('lease'),
},t=>[
  primaryKey({columns:[t.pull,t.kind]}),
  index('scm_signal_source').on(t.source,t.kind,t.pull),
  index('scm_signal_due').on(t.due,t.pull),
]);

// A managed connection binds exactly one destination repository to one workspace.
// The original GitHub App operator bindings keep their existing scm_pulls identity.
export const scmConnections=sqliteTable('scm_connections',{
  id:text('id').primaryKey().notNull(),
  workspace:text('workspace').notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
  lifecycle:integer('lifecycle').notNull(),
  provider:text('provider').notNull(),
  path:text('path').notNull(),
  repository:text('repository'),
  installation:integer('installation'),
  credentials:text('credentials'),
  readers:text('readers').notNull().default('[]'),
  reviews:integer('reviews').notNull().default(0),
  checks:integer('checks').notNull().default(0),
  state:text('state').notNull(),
  creator:integer('creator').notNull(),
  created:integer('created').notNull(),
  expires:integer('expires'),
  revision:integer('revision').notNull().default(1),
  epoch:integer('epoch').notNull().default(1),
  hookAt:integer('hook_at'),
  verified:integer('verified'),
  synced:integer('synced'),
  cursor:text('cursor'),
  due:integer('due'),
  lease:text('lease'),
  attempts:integer('attempts').notNull().default(0),
  error:text('error'),
  sequence:integer('sequence').notNull().default(0),
},t=>[
  uniqueIndex('scm_repository').on(t.workspace,t.provider,t.repository),
  index('scm_destination').on(t.provider,t.installation,t.repository),
  index('scm_scan').on(t.due),
  index('scm_pending').on(t.expires),
]);
export const scmReceipts=sqliteTable('scm_receipts',{
  connection:text('connection').notNull().references(()=>scmConnections.id,{onDelete:'cascade'}),
  delivery:text('delivery').notNull(),
  expires:integer('expires').notNull(),
},t=>[primaryKey({columns:[t.connection,t.delivery]}),index('scm_receipt_expiry').on(t.expires)]);
export const scmAudit=sqliteTable('scm_audit',{
  id:id(),workspace:text('workspace').notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
  connection:text('connection').notNull(),actor:integer('actor').notNull(),
  action:text('action').notNull(),created:integer('created').notNull(),readers:text('readers'),
  signals:text('signals'),
},t=>[index('scm_workspace_audit').on(t.workspace,t.id)]);

// Replacing a repository policy invalidates its release key and previous consent.
export const scmPolicies=sqliteTable('scm_policies',{
  connection:text('connection').primaryKey().notNull().references(()=>scmConnections.id,{onDelete:'cascade'}),
  consent:text('consent').notNull(), created:integer('created').notNull(), actor:integer('actor').notNull(),
  disclose:integer('disclose').notNull(), staging:text('staging'), production:text('production'), secret:text('secret'),
});
export const scmReleases=sqliteTable('scm_releases',{
  pull:integer('pull').notNull().references(()=>scmPulls.id,{onDelete:'cascade'}),
  stage:text('stage').notNull(), source:text('source').notNull(), outcome:text('outcome').notNull(),
  occurred:integer('occurred').notNull(), verified:integer('verified').notNull(),
},t=>[primaryKey({columns:[t.pull,t.stage]})]);
export const scmProjects=sqliteTable('scm_projects',{
  workspace:text('workspace').primaryKey().notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
  revision:integer('revision').notNull(), writes:integer('writes').notNull(), changed:integer('changed').notNull(),
});
export const scmRules=sqliteTable('scm_rules',{
  id:id(),workspace:text('workspace').notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
  mode:text('mode').notNull(), revision:integer('revision').notNull(), actor:integer('actor').notNull(),
  config:text('config').notNull(), changed:integer('changed').notNull(),
},t=>[index('scm_rules_project').on(t.workspace,t.mode)]);
export const scmActions=sqliteTable('scm_actions',{
  id:id(),workspace:text('workspace').notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
  rule:integer('rule'), revision:integer('revision').notNull(), actor:integer('actor').notNull(),
  scope:text('scope').notNull(), issue:integer('issue').references(()=>issues.id,{onDelete:'cascade'}),
  evidence:text('evidence'), action:text('action').notNull(), reason:text('reason'), created:integer('created').notNull(),
  version:integer('version'), previous:text('previous'), target:text('target'), build:text('build'),
  previousAssignee:integer('previous_assignee'),targetAssignee:integer('target_assignee'),
},t=>[
  index('scm_activity').on(t.workspace,t.id),
  index('scm_action_issue').on(t.issue,t.rule,t.id),
  uniqueIndex('scm_decision').on(t.issue,t.rule,t.evidence).where(sql`action IN ('apply','automatic','dismiss')`),
]);
export const scmQueue=sqliteTable('scm_queue',{
  issue:integer('issue').primaryKey().notNull().references(()=>issues.id,{onDelete:'cascade'}),
  workspace:text('workspace').notNull().references(()=>workspaces.code,{onDelete:'cascade'}),
  version:integer('version').notNull(), stamp:text('stamp').notNull(), due:integer('due').notNull(),
},t=>[index('scm_queue_due').on(t.workspace,t.due)]);
export const scmSubscriptions=sqliteTable('scm_subscriptions',{
  user:integer('user').primaryKey().notNull().references(()=>users.id,{onDelete:'cascade'}),
  settings:text('settings').notNull(),
});
export const scmSeen=sqliteTable('scm_seen',{
  user:integer('user').notNull().references(()=>scmSubscriptions.user,{onDelete:'cascade'}),
  pull:integer('pull').notNull().references(()=>scmPulls.id,{onDelete:'cascade'}),
  topic:text('topic').notNull(), stamp:text('stamp').notNull(),
},t=>[primaryKey({columns:[t.user,t.pull,t.topic]}),index('scm_seen_pull').on(t.pull)]);

// A page-local reference survives project restore, which assigns new bucket keys.
export const knowledgeFiles=sqliteTable('knowledge_files',{
  id:text('id').primaryKey().notNull(),
  pageId:text('page_id').notNull().references(()=>knowledgePages.id,{onDelete:'cascade'}),
  ref:text('ref').notNull(),
  version:integer('version').notNull(),
  name:text('name').notNull(),
  type:text('type').notNull(),
  size:integer('size').notNull(),
},t=>[uniqueIndex('knowledge_file_ref').on(t.pageId,t.ref)]);
