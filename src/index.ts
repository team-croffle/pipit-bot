import { container } from '@sapphire/framework';

import { startApiServer } from './api/server.js';
import { loadAccountLinks } from './lib/account-links.js';
import { startAuditRetention } from './lib/audit/retention.js';
import { loadAuditSettings } from './lib/audit/settings.js';
import { startAuth } from './lib/auth/start.js';
import { setAllowPrivateAddresses } from './lib/blog/address.js';
import { startBlogWatch } from './lib/blog/poller.js';
import { loadBlogSettings } from './lib/blog/settings.js';
import { startCalendarWatch } from './lib/calendar/cache.js';
import { setCalendarAccount } from './lib/calendar/google.js';
import { startReminderSchedule } from './lib/calendar/reminder-scheduler.js';
import { sendReminder } from './lib/calendar/reminder-send.js';
import { loadReminderSettings } from './lib/calendar/reminder-settings.js';
import { startSentReminderRetention } from './lib/calendar/sent-store.js';
import { loadCalendarSettings } from './lib/calendar/settings.js';
import { CustomClient } from './lib/client.js';
import { closeDatabase, connectDatabase } from './lib/db/client.js';
import { loadFeatures, setFeatureUnavailable } from './lib/features.js';
import { loadTrackedMessages } from './lib/github/message-tracker.js';
import { loadGithubNotifySettings } from './lib/github/settings.js';
import { loadGuildEventSettings } from './lib/guild-event-settings.js';
import { loadLanguageSettings } from './lib/i18n/settings.js';
import { loadInviteStats } from './lib/invite-stats.js';
import { loadPlaybackOptions } from './lib/music/playback-options.js';
import { loadPlaylists } from './lib/music/playlists/store.js';
import { startPlayRetention } from './lib/music/recap/recorder.js';
import { loadRecapSettings } from './lib/music/recap/settings.js';
import { startWorkerWatch } from './lib/music/worker-status.js';
import { loadReactionRoleSettings } from './lib/reaction-roles/settings.js';
import { env } from './lib/setup.js';
import { loadUsers } from './lib/users/store.js';

const client = new CustomClient(env);

const main = async () => {
  try {
    // First: everything after it may read a table.
    await connectDatabase();
    await loadGuildEventSettings();
    await loadGithubNotifySettings();
    await loadUsers();
    await loadAccountLinks();
    // After users: the first admin and the development accounts are users.
    await startAuth(env);
    // Before login: the command registry, filled at login, leaves out switched-off features.
    await loadFeatures();
    setFeatureUnavailable('calendar', env.googleServiceAccount ? null : 'no-credentials');
    await loadAuditSettings();
    // Before the recap's: it may carry the recap's old language setting over.
    await loadLanguageSettings();
    await loadRecapSettings();
    await loadTrackedMessages();
    await loadReactionRoleSettings();
    await loadInviteStats();
    await loadPlaylists();
    await loadPlaybackOptions();
    await loadCalendarSettings();
    await loadReminderSettings();
    setAllowPrivateAddresses(env.blogAllowPrivateAddresses);
    await loadBlogSettings();
    startWorkerWatch();
    setCalendarAccount(env.googleServiceAccount);
    startCalendarWatch();
    startReminderSchedule((reminder) => sendReminder(reminder));
    startBlogWatch();
    startAuditRetention();
    startPlayRetention();
    startSentReminderRetention();
    startApiServer(env, {
      info(message: string) {
        container.logger.info(message);
      },
      error(message: unknown, ...rest: unknown[]) {
        container.logger.error(message, ...rest);
      },
    });

    container.logger.info('Logging in');
    await client.login();
    container.logger.info('Logged in');
  } catch (error) {
    container.logger.fatal(error);
    await client.destroy();
    await closeDatabase();
    process.exit(1);
  }
};

void main();
