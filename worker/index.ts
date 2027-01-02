import { runDigestSchedule } from '../server/digest-schedule.mjs';
import { sendConfiguredPreview } from '../server/issue-mail.mjs';
import { refreshDue, wakeWorkflows } from '../server/scm/index.mjs';
import { runWorkflows } from '../server/scm/transitions.mjs';
import { backfillBmps } from '../server/bmp-attachments.mjs';
import { runMaintenanceJobs } from '../server/scheduled-maintenance.mjs';
import { backfillThumbnails } from '../server/attachment-thumbnails.mjs';
import { renderThumbnail, bmpToJpeg } from '../server/render-thumbnail.mjs';
import { sendFeedbackEmails, sendReporterFixEmails } from '../server/reporter-fixes.mjs';
import { sendDeadlineReminders } from '../server/project-deadlines.mjs';
import { maintainProjects } from '../server/project-lifecycle.mjs';
import { archiveTraffic, checkTrafficExpiry, expireTraffic } from '../server/traffic-archive.mjs';
import { pageArrival, pageRelayPath, withWorkerLog } from '../server/access-log.mjs';
import { api, requestClient } from '../server/api.mjs';
import { buildInfo, stampShell } from '../server/build-info.mjs';
import shellTemplate from '../app/tracker-shell.html?raw';
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const shell = stampShell(shellTemplate, buildInfo);

const worker = {
  async scheduled(event: ScheduledController, env: Cloudflare.Env) {
    console.info('Scheduled Worker invoked', {cron: event.cron, scheduledTime: event.scheduledTime});
    if (event.cron === "1-59/5 * * * *") {
      await refreshDue(env);
      return runWorkflows(env);
    }
    if (event.cron === "2-59/5 * * * *") await runMaintenanceJobs({
      deadlines: () => sendDeadlineReminders(env),
      traffic: () => expireTraffic(env.BUCKET),
    });
    else if (event.cron === "3-59/5 * * * *") await runMaintenanceJobs({
      feedback: () => sendFeedbackEmails(env),
      digests: () => sendReporterFixEmails(env),
    });
    // Personal digests get their own invocation: with the two jobs above they would exceed the
    // 50-subrequest budget that those jobs are sized for (server/reporter-fixes.mjs).
    else if (event.cron === "4-59/5 * * * *") await runMaintenanceJobs({
      issueDigests: () => runDigestSchedule(env, 'cron'),
    });
    else await runMaintenanceJobs({
      projects: () => maintainProjects(env),
      bmps: () => backfillBmps(env, bmpToJpeg),
      thumbnails: () => backfillThumbnails(env, renderThumbnail),
    });
  },
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const client = await requestClient(request, env);
    const { pathname } = new URL(request.url);
    if (pathname === pageRelayPath) {
      const arrival = pageArrival(request, client);
      if (arrival) {
        archiveTraffic(env.BUCKET, ctx, arrival);
        return new Response(null, { status: 204 });
      }
    }
    return withWorkerLog(request, client, () => {
      if (request.method === 'GET' && pathname === '/api/version') {
        ctx.waitUntil(sendConfiguredPreview(env).catch(() => console.error('Digest preview failed')));
      }
      // Use lightweight requests only. Exports and uploads need their own subrequest budget.
      if (request.method === 'GET' && (pathname === '/api/version' || pathname.endsWith('/session') && pathname.startsWith('/api/'))) {
        ctx.waitUntil(wakeWorkflows(env).catch(() => console.error('Background repository refresh failed')));
        ctx.waitUntil(runDigestSchedule(env, 'api').catch(() => console.error('Background digest check failed')));
        ctx.waitUntil(checkTrafficExpiry(env).catch(() => console.error('Background traffic cleanup failed')));
      }
      if (pathname.startsWith("/api/")) return api(request, env, ctx, renderThumbnail, bmpToJpeg, client);
      // The production tracker is a static document. All state changes go through the API.
      // Static asset requests are handled by the Workers Assets binding before this entry.
      if (import.meta.env.PROD) {
        if (!/^\/(?:login\/?|admin\/?|projects\/[^/]+\/(?:login|admin)\/?)?$/.test(pathname)) {
          return new Response("Page not found", { status: 404 });
        }
        if (request.method !== "GET" && request.method !== "HEAD") {
          return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
        }
        return new Response(request.method === "HEAD" ? null : shell, { headers: {
          "Content-Type": "text/html; charset=utf-8",
          // Ask intermediaries to preserve the shell. Injected inline scripts violate its CSP.
          "Cache-Control": "no-transform",
          "Content-Security-Policy": "frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com",
          "Referrer-Policy": "same-origin",
          "X-Content-Type-Options": "nosniff",
        }});
      }
      let binding = ctx.props?.CONNECTORS;
      // Local preview emulates the same request-scoped capability. This branch and
      // the auxiliary service binding are absent from production builds.
      if (import.meta.env.DEV && !binding && env.CONNECTORS) {
        const preview = env.CONNECTORS;
        const expiresAt = Date.now() + 60_000;
        binding = {
          async getContext() {
            if (Date.now() >= expiresAt) return { status: "request_context_expired" };
            return preview.getContext?.() ?? { status: "binding_unavailable" };
          },
          async invoke(connectorId, actionName, args) {
            if (Date.now() >= expiresAt) {
              return { status: "request_context_expired", message: "This request has expired. Please try again." };
            }
            return preview.invoke(connectorId, actionName, args);
          },
        };
      }
      return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
    }, (record: object) => archiveTraffic(env.BUCKET, ctx, record));
  },
};

export default worker;

