import { Groq } from 'groq-sdk';
import dotenv from 'dotenv';

dotenv.config();

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

export async function analyzeAndGenerateEmail(
  businessName: string,
  url: string,
  scrapedText: string,
  leadId?: string
): Promise<{ subject: string; body: string }> {
  // Legacy function that combines both steps, keeping it for backward compatibility if needed
  const analysis = await analyzeWebsite(businessName, url, scrapedText);
  return generateEmailFromAnalysis(businessName, url, analysis, leadId);
}

export async function analyzeWebsite(
  businessName: string,
  url: string,
  scrapedText: string
): Promise<string> {
  const prompt = `
You are an expert business intelligence analyst for a premium Web Development & Design Agency called "DevCraft Studio".
You are analyzing the website of: ${businessName} (Website: ${url}).

Here is text scraped from their website:
"""
${scrapedText.substring(0, 3500)}
"""

YOUR GOAL: Analyze the scraped website text and identify REAL issues or weaknesses you can infer from the content.

ISSUES TO LOOK FOR:
- If the text looks cluttered or has too much content crammed together
- If there's no mention of mobile or responsive design
- If the site seems outdated (old copyright year, old-style language)
- If page load seems heavy (lots of images, scripts mentioned)
- If there's no clear CTA or the messaging is confusing
- If there's no blog/SEO content visible
- If the design seems basic or template-like
- If broken links, missing pages, or errors are hinted at

Respond with a concise 2-3 sentence summary of the top 2 issues found, or state that the site looks great but could use a modern refresh if no specific issues are found. Do NOT write an email. Just the analysis.
  `.trim();

  try {
    const response = await groq.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: 'openai/gpt-oss-120b',
      temperature: 0.5,
    });

    return response.choices[0]?.message?.content || 'The site looks basic and could benefit from a modern, responsive redesign.';
  } catch (err: any) {
    console.error('Groq AI Website Analysis failed:', err.message);
    return 'The site looks basic and could benefit from a modern, responsive redesign.';
  }
}

export async function generateEmailFromAnalysis(
  businessName: string,
  url: string,
  analysis: string,
  leadId?: string
): Promise<{ subject: string; body: string }> {
  const prompt = `
You are an expert cold email copywriter for a premium Web Development & Digital Experience Agency led by Founder Mrityy Dev (Portfolio: https://mritify.online).

You are writing a consultative, high-converting cold email to: ${businessName} (Website: ${url}).

Here is the AI analysis of their website:
"""
${analysis}
"""

YOUR GOAL: Write an attractive, professional cold email offering modern web development / redesign services based on the specific issues found in the analysis.

CRITICAL RULES:
1. The email body MUST be formatted in clean, modern HTML with inline styling suitable for Gmail:
   - Use <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; font-size: 15px;"> as wrapper.
   - Use <p style="margin-bottom: 14px;"> for paragraphs.
   - Highlight key improvements using <b> tags.
   - Mention the portfolio link https://mritify.online prominently as a proof of quality and past work.
   - Include an attractive CTA button or link: <a href="https://mritify.online" style="display: inline-block; background-color: #4f46e5; color: #ffffff; padding: 10px 20px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 14px; margin: 10px 0 16px;">View My Portfolio & Recent Work &rarr;</a>
2. Keep the copy crisp, helpful, and high-value (under 120 words total).
3. Subject line must be 4-7 words, personal, curiosity-inducing, mentioning ${businessName} or their website.
4. Do NOT start with cliché greetings like "I hope this email finds you well" or "I was browsing the internet". Start directly with a sharp observation about their website.
5. Offer a free 10-minute video audit or redesign mockup as low-pressure CTA.
6. Sign off strictly as:
   <div style="margin-top: 20px; padding-top: 14px; border-top: 1px solid #e5e7eb;">
     <strong style="color: #111827; font-size: 15px;">Mrityy Dev</strong><br/>
     <span style="color: #6b7280; font-size: 13px;">Founder & Lead Developer</span><br/>
     <a href="https://mritify.online" style="color: #4f46e5; text-decoration: none; font-size: 13px; font-weight: 600;">mritify.online</a>
   </div>
7. Do NOT use HTML entities like &#39; — use standard quotes.

Respond ONLY with a JSON object in this exact format:
{
  "subject": "Short specific subject",
  "body": "<div style=\\"font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; font-size: 15px;\\">...</div>"
}
  `.trim();

  try {
    const response = await groq.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: 'openai/gpt-oss-120b',
      temperature: 0.7,
      response_format: { type: 'json_object' },
    });

    const content = response.choices[0]?.message?.content;
    if (!content) throw new Error('No content returned from Groq');

    const result = JSON.parse(content);

    let cleanSubject = (result.subject || `Quick observation regarding ${businessName}`)
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/<[^>]*>/g, '');

    const pixel = leadId ? `<img src="${process.env.BACKEND_URL || 'http://localhost:5000'}/api/track/open/${leadId}" width="1" height="1" style="display:none;" alt="" />` : '';
    let htmlBody = result.body || '';
    htmlBody += pixel;

    return {
      subject: cleanSubject,
      body: htmlBody,
    };
  } catch (err: any) {
    console.error('Groq AI Email Generation failed:', err.message);
    const pixel = leadId ? `<img src="${process.env.BACKEND_URL || 'http://localhost:5000'}/api/track/open/${leadId}" width="1" height="1" style="display:none;" alt="" />` : '';
    return {
      subject: `Improving ${businessName}'s Website Experience`,
      body: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; font-size: 15px; max-width: 600px;">
  <p style="margin-bottom: 14px;">Hey team at <b>${businessName}</b>,</p>
  <p style="margin-bottom: 14px;">I was exploring your site (<b>${url}</b>) and noticed a few quick opportunities to noticeably improve mobile responsiveness, page speed, and visitor conversion rates.</p>
  <p style="margin-bottom: 14px;">I specialize in crafting high-speed, modern websites that turn visitors into paying clients. You can view some of my recent client builds and design work here:</p>
  <div style="margin: 18px 0;">
    <a href="https://mritify.online" target="_blank" style="display: inline-block; background-color: #4f46e5; color: #ffffff; padding: 11px 22px; border-radius: 7px; text-decoration: none; font-weight: 600; font-size: 14px; box-shadow: 0 2px 4px rgba(79, 70, 229, 0.25);">Explore My Portfolio &amp; Work &rarr;</a>
  </div>
  <p style="margin-bottom: 14px;">Would you be open to a quick, free 10-minute video audit of your site with actionable design recommendations? No sales pressure at all.</p>
  <div style="margin-top: 22px; padding-top: 14px; border-top: 1px solid #e5e7eb;">
    <strong style="color: #111827; font-size: 15px;">Mrityy Dev</strong><br/>
    <span style="color: #6b7280; font-size: 13px;">Founder &amp; Lead Developer</span><br/>
    <a href="https://mritify.online" target="_blank" style="color: #4f46e5; text-decoration: none; font-size: 13px; font-weight: 600;">mritify.online</a>
  </div>
</div>${pixel}`,
    };
  }
}


/**
 * Generates raw text completions from Groq for generic prompts (e.g. reply monitoring)
 */
export async function generateAIResponse(prompt: string): Promise<string> {
  try {
    const response = await groq.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: 'openai/gpt-oss-120b',
      temperature: 0.7,
    });
    return response.choices[0]?.message?.content || '';
  } catch (err: any) {
    console.error('Groq AI Response generation failed:', err.message);
    return '';
  }
}
