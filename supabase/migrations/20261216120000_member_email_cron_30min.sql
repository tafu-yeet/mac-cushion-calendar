-- Member emails every 30 minutes instead of every 15. Each run of the site's email job costs about
-- 350 ms of Vercel CPU and most send nothing; this halves that (about 10% of the site's CPU).
--
-- Timing stays right: a reminder goes out for an event starting within the next 75 minutes
-- (REMINDER_WINDOW_MINUTES in src/lib/email/select.ts), so a run every 30 minutes still sends it
-- 45 to 75 minutes ahead. Club-posts emails (8 AM to 9 PM) and the Sunday picks (after 6 PM) only
-- move by up to 15 minutes.
select cron.alter_job(
  (select jobid from cron.job where jobname = 'send-member-emails'),
  schedule := '*/30 * * * *'
);
