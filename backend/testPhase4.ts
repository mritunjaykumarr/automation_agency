import dotenv from 'dotenv';
dotenv.config();

import { analyzeAndGenerateEmail } from './src/services/aiEngine';

async function testPhase4() {
  console.log('--- TESTING PHASE 4: AI & N8N ---');
  
  console.log('\n1. Testing Groq AI Generation...');
  const businessName = "Acme Web Solutions";
  const url = "https://acmewebsolutions.com";
  const scrapedText = `
    Acme Web Solutions is a premium digital agency. 
    We build custom websites and web applications for retail businesses. 
    Our clients struggle with slow load times and outdated designs. 
    We help them increase their conversion rates by 30% with modern tech stacks.
  `;

  try {
    const aiResult = await analyzeAndGenerateEmail(businessName, url, scrapedText);
    console.log('✅ AI generated successfully!');
    console.log('Subject:', aiResult.subject);
    console.log('Body:', aiResult.body);

    console.log('\n2. Pushing directly to n8n Webhook...');
    
    const webhookUrl = process.env.N8N_WEBHOOK_URL;
    if (!webhookUrl) throw new Error("Missing N8N_WEBHOOK_URL in .env");

    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'founder@acmewebsolutions.com',
        subject: aiResult.subject,
        body: aiResult.body,
        leadId: 'test-lead-id-1234'
      }),
    });

    if (!response.ok) {
      throw new Error(`n8n webhook failed: ${response.status}`);
    }

    console.log('\n✅ Push successful! Please check your n8n workflow.');
    process.exit(0);
  } catch (error: any) {
    console.error('❌ Test failed:', error.message);
    process.exit(1);
  }
}

testPhase4();
