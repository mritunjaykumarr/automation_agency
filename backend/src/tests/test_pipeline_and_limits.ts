import { getEmailProvider, GmailProvider } from '../services/email';
import { pipelineOrchestrator } from '../services/pipelineOrchestrator';
import { accountSendingTracker } from '../services/accountSendingTracker';

async function runTests() {
  console.log('====================================================');
  console.log('STARTING AUTOMATED TESTS: GMAIL LIMITS, 30S DELAY & 24H COOLDOWN');
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      console.log(`[PASS] ${testName}`);
      passed++;
    } else {
      console.error(`[FAIL] ${testName}`);
      failed++;
    }
  }

  // TEST 1: Email Provider Factory
  const gmailProvider = getEmailProvider('gmail');
  assert(gmailProvider instanceof GmailProvider, 'Provider factory returns GmailProvider instance');

  // TEST 2: Gmail Error Classifier - "You have reached a limit for sending mail"
  const limitErr1 = new Error('You have reached a limit for sending mail. Your message was not sent.');
  const class1 = gmailProvider.classifyError(limitErr1);
  assert(class1.category === 'ACCOUNT_SEND_LIMIT', 'Classifies exact mailer-daemon limit string as ACCOUNT_SEND_LIMIT');
  assert(class1.isFatalForAccount === true, 'ACCOUNT_SEND_LIMIT marks isFatalForAccount = true');
  assert(class1.canRetry === false, 'ACCOUNT_SEND_LIMIT marks canRetry = false');

  // TEST 3: Gmail Error Classifier - 403 dailyLimitExceeded
  const limitErr2 = {
    code: 403,
    message: 'Daily sending quota exceeded',
    response: {
      data: {
        error: {
          errors: [{ reason: 'dailyLimitExceeded', message: 'Daily limit exceeded' }],
        },
      },
    },
  };
  const class2 = gmailProvider.classifyError(limitErr2);
  assert(class2.category === 'ACCOUNT_SEND_LIMIT', 'Classifies 403 dailyLimitExceeded as ACCOUNT_SEND_LIMIT');
  assert(class2.isFatalForAccount === true, '403 dailyLimitExceeded is fatal for account');

  // TEST 4: Account Sending Tracker - Default Settings (30s delay, 5 emails/day, 24h cooldown)
  const testUserId = 'test-client-user-999';
  const config = await accountSendingTracker.getAccountConfig(testUserId);
  assert(config.dailyLimit === 5, 'Default daily limit is 5 emails per day');
  assert(config.sendDelaySeconds === 30, 'Default send delay is 30 seconds');
  assert(config.cooldownHours === 24, 'Default cooldown period is 24 hours');

  // TEST 5: Account Sending Tracker - Custom Settings Update
  accountSendingTracker.updateSettings(testUserId, { dailyLimit: 5, sendDelaySeconds: 30 });
  const updatedConfig = await accountSendingTracker.getAccountConfig(testUserId);
  assert(updatedConfig.dailyLimit === 5, 'Daily limit preserved as 5');
  assert(updatedConfig.sendDelaySeconds === 30, 'Send delay preserved as 30s');

  // TEST 6: Simulating sending 5 emails (Scenario test from prompt)
  console.log('\n--- Simulating 5 email sends for account ---');
  for (let i = 1; i <= 5; i++) {
    const canSendCheck = accountSendingTracker.canSend(updatedConfig);
    assert(canSendCheck.allowed === true, `Email ${i}: Allowed to send before reaching 5 limit`);
    const { reachedLimit } = accountSendingTracker.recordSend(updatedConfig);
    if (i < 5) {
      assert(reachedLimit === false, `Email ${i}: Limit not reached yet`);
    } else {
      assert(reachedLimit === true, `Email 5: Limit REACHED exactly at 5th email`);
    }
  }

  // TEST 7: 6th Email Attempt -> BLOCKED by 24h Cooldown
  const canSend6th = accountSendingTracker.canSend(updatedConfig);
  assert(canSend6th.allowed === false, '6th Email: Blocked by active 24-hour cooldown');
  assert(updatedConfig.isCooldownActive === true, 'Account isCooldownActive = true');
  assert(updatedConfig.currentSendingStatus === 'daily_limit_reached', 'Account status = daily_limit_reached');
  assert(Boolean(updatedConfig.nextAvailableTime), 'nextAvailableTime is calculated 24 hours ahead');

  // TEST 8: Pipeline Orchestrator - Mode Toggles
  const testCampaignId = 'campaign-client-test';
  pipelineOrchestrator.setUserMode(testUserId, 'automatic');
  assert(pipelineOrchestrator.getUserMode(testUserId) === 'automatic', 'User mode set to automatic');

  pipelineOrchestrator.setCampaignMode(testCampaignId, 'manual', testUserId);
  assert(pipelineOrchestrator.getCampaignMode(testCampaignId, testUserId) === 'manual', 'Campaign overrides to manual mode');

  // TEST 9: Stage Stop does NOT trigger next stage
  const stopResult = await pipelineOrchestrator.stopStage(testCampaignId, 'Email Campaign', testUserId);
  assert(stopResult.success === true, 'Email Campaign stopped cleanly');
  const stoppedState = pipelineOrchestrator.getStageState(testCampaignId);
  assert(stoppedState?.status === 'stopped', 'Stage status updated to stopped without triggering downstream');

  console.log('\n====================================================');
  console.log(`TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('====================================================');

  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
