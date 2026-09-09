import dotenv from 'dotenv';
dotenv.config();

import { analyzeWebsite, generateEmailFromAnalysis, generateAIResponse } from '../src/services/aiEngine';
import { CalendlyService } from '../src/services/calendlyService';

async function verifyPipeline() {
  console.log('--- 1. Testing Calendly Token & Link Generation ---');
  try {
    const user = await CalendlyService.getCurrentUser();
    console.log('Authenticated Calendly user:', user.name);
    const eventTypes = await CalendlyService.getEventTypes(user.uri);
    console.log('Event types count:', eventTypes.length);
    if (eventTypes.length > 0) {
      const link = await CalendlyService.createSingleUseSchedulingLink(eventTypes[0].uri);
      console.log('Single-use booking link generated:', link);
    }
  } catch (err: any) {
    console.error('Calendly test error:', err.message);
  }

  console.log('\n--- 2. Testing AI Website Analysis & Attractive Email Copy ---');
  try {
    const testSite = 'https://mritify.online';
    const sampleText = 'Mritunjay Kumar - Full Stack Software Developer & Automation Specialist building high converting platforms, Next.js apps, and automated workflows.';
    const analysis = await analyzeWebsite('Mritify Tech', testSite, sampleText);
    console.log('AI Analysis:', analysis);

    const email = await generateEmailFromAnalysis('Mritify Tech', testSite, analysis);
    console.log('Subject:', email.subject);
    console.log('Body includes mritify.online:', email.body.includes('https://mritify.online'));
    console.log('Body includes Mrityy Dev:', email.body.includes('Mrityy Dev'));
  } catch (err: any) {
    console.error('AI test error:', err.message);
  }

  console.log('\n--- 3. Testing AI Intent Detection for Reply Simulation ---');
  try {
    const reply1 = "Hi Mrityy, sounds great! Can we jump on a quick 15 minute call this Thursday?";
    const aiResp1 = await generateAIResponse(
      `The prospect (test@example.com) replied to our outreach email. Here is their reply: "${reply1}". 
If they express interest in a call, meeting, demo, or discussing further, output exactly "INTENT: MEETING" on the first line, followed by a proposed polite reply. 
If they explicitly decline or say remove/unsubscribe, output "INTENT: REJECTED". 
Otherwise, generate a helpful consultative reply answering their query.`
    );
    console.log('Meeting Reply Response:', aiResp1.split('\n')[0]);
    console.log('Is Meeting Intent:', aiResp1.includes('INTENT: MEETING'));

    const reply2 = "Please remove our address from your mailing list, not interested.";
    const aiResp2 = await generateAIResponse(
      `The prospect (test@example.com) replied to our outreach email. Here is their reply: "${reply2}". 
If they express interest in a call, meeting, demo, or discussing further, output exactly "INTENT: MEETING" on the first line, followed by a proposed polite reply. 
If they explicitly decline or say remove/unsubscribe, output "INTENT: REJECTED". 
Otherwise, generate a helpful consultative reply answering their query.`
    );
    console.log('Rejection Reply Response:', aiResp2.split('\n')[0]);
    console.log('Is Rejected Intent:', aiResp2.includes('INTENT: REJECTED'));
  } catch (err: any) {
    console.error('Reply AI test error:', err.message);
  }
}

verifyPipeline();
