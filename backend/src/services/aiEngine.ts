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
You are an expert cold email copywriter for a premium Web Development & Design Agency called "DevCraft Studio" run by Mritunjay Kumar.

You are writing a cold email to: ${businessName} (Website: ${url}).

Here is the AI analysis of their website:
"""
${analysis}
"""

YOUR GOAL: Write a cold email offering web development services to fix/improve their site based on the analysis provided.

CRITICAL RULES:
1. The email body MUST be in clean HTML format using <p>, <b>, <i>, <br>, and <ul>/<li> tags.
2. Keep the email SHORT — maximum 5-6 sentences across 3-4 short paragraphs.
3. Subject line must be 4-7 words max, feel personal and specific to THEIR website. Do NOT use generic subjects.
4. Do NOT start with "I came across your website" or "I noticed your business online."
5. Start by pointing out a SPECIFIC observation about their website (from the analysis).
6. Use <b> for the key improvement you can offer.
7. Use <i> for a brief, conversational aside that builds credibility.
8. Offer a FREE quick audit or a 10-minute call as the CTA — very low pressure.
9. Sign off with: Mritunjay Kumar, Founder — DevCraft Studio
10. Do NOT use HTML entities like &#39; — use straight characters only.
11. The tone should be helpful and observational, NOT salesy. Like a fellow developer pointing something out.

EMAIL STRUCTURE:
<p>Specific observation about their website (what you noticed)</p>
<p>What fixing this would do for them — <b>the benefit</b></p>
<p><i>Brief credibility line — what you do</i></p>
<p>Low-pressure CTA + signature</p>

Respond ONLY with a JSON object in exactly this format:
{
  "subject": "Short specific subject",
  "body": "<p>HTML formatted email body here...</p>"
}
  `.trim();

  try {
    const response = await groq.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: 'openai/gpt-oss-120b',
      temperature: 0.75,
      response_format: { type: 'json_object' },
    });

    const content = response.choices[0]?.message?.content;
    if (!content) throw new Error('No content returned from Groq');

    const result = JSON.parse(content);

    let cleanSubject = (result.subject || `Quick note about ${businessName}`)
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/<[^>]*>/g, '');

    const pixel = leadId ? `<img src="${process.env.BACKEND_URL || 'http://localhost:5000'}/api/track/open/${leadId}" width="1" height="1" style="display:none;" />` : '';
    let htmlBody = result.body || '';
    htmlBody += pixel;

    return {
      subject: cleanSubject,
      body: htmlBody,
    };
  } catch (err: any) {
    console.error('Groq AI Email Generation failed:', err.message);
    const pixel = leadId ? `<img src="${process.env.BACKEND_URL || 'http://localhost:5000'}/api/track/open/${leadId}" width="1" height="1" style="display:none;" />` : '';
    return {
      subject: `Quick note about ${businessName}'s site`,
      body: `<p>Hey there,</p>
<p>I took a quick look at <b>${businessName}</b>'s website and noticed a few areas where the design and user experience could be tightened up — especially on mobile.</p>
<p><i>We specialize in modern, high-converting website redesigns for businesses like yours.</i></p>
<p>Would you be open to a free 10-minute site audit? No strings attached — just some quick wins I can share.</p>
<p>Best regards,<br/><b>Mritunjay Kumar</b><br/>Founder — DevCraft Studio</p>${pixel}`,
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
