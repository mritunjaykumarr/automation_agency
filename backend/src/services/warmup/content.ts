/**
 * Everyday emails for warm-up: short, varied, no links or sales words, so
 * they read like the normal back-and-forth between colleagues.
 */

export type Rng = () => number;

const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length]!;

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const TIMES = ['10:30', '11', '2pm', '3:30', '4', 'after lunch', 'first thing in the morning'];

interface Topic {
  subjects: string[];
  bodies: string[];
}

const TOPICS: Topic[] = [
  {
    subjects: ['Quick catch-up', 'Catch-up this week?', 'Short call'],
    bodies: [
      'Do you have 15 minutes on {day} for a quick catch-up? {time} works for me, but I can move around you.',
      'Could we find a few minutes this week to go through where things are? {day} at {time} would suit me.',
    ],
  },
  {
    subjects: ['Notes from today', 'Today\u2019s notes', 'Follow-up from earlier'],
    bodies: [
      'Thanks for earlier. I\u2019ve written up the main points and will tidy them before {day}. Let me know if I missed anything.',
      'Good talking today. I\u2019ll send the cleaned-up notes by {day}, and we can pick up the open questions then.',
    ],
  },
  {
    subjects: ['Small update', 'Where things stand', 'Progress so far'],
    bodies: [
      'Small update: the first part is done and I\u2019m working through the rest now. Should be in decent shape by {day}.',
      'Things are moving along. I\u2019ve sorted the trickier bits and expect to wrap up around {day}.',
    ],
  },
  {
    subjects: ['A question', 'Quick question', 'Wanted to check something'],
    bodies: [
      'Quick question: do you remember which version we agreed to keep? I want to make sure I\u2019m working from the right one.',
      'Before I carry on, did we decide to keep the shorter layout or the longer one? Either is fine with me.',
    ],
  },
  {
    subjects: ['Thanks', 'Thank you', 'Appreciated'],
    bodies: [
      'Thanks again for the help last week, it saved me a lot of time.',
      'Just wanted to say thanks for looking over my draft. Your comments were really useful.',
    ],
  },
  {
    subjects: ['Plan for next week', 'Next week', 'Looking ahead'],
    bodies: [
      'For next week I\u2019m thinking we focus on the bits that are still open, then review everything on {day}. Does that work for you?',
      'I\u2019ve blocked some time on {day} to plan the next steps. Happy to share the outline beforehand if helpful.',
    ],
  },
  {
    subjects: ['Lunch?', 'Coffee sometime?', 'Coffee on {day}?'],
    bodies: [
      'Are you free for a coffee on {day}? It\u2019s been a while since we had a proper chat.',
      'Fancy lunch sometime next week? {day} is fairly open for me.',
    ],
  },
  {
    subjects: ['Reading recommendation', 'Something you might like', 'Book idea'],
    bodies: [
      'I finished the book I mentioned and I think you\u2019d enjoy it. Happy to lend it next time we meet.',
      'I came across a really good piece on planning projects and thought of our chat. I\u2019ll tell you about it on {day}.',
    ],
  },
];

const GREETINGS = ['Hi {name},', 'Hey {name},', 'Hello {name},', 'Hi {name}'];
const CLOSERS = ['', 'No rush on this.', 'Let me know what you think.', 'Hope your week is going well.', 'Speak soon.'];
const SIGNOFFS = ['Thanks,', 'Best,', 'Cheers,', 'Many thanks,', 'Talk soon,', ''];

const REPLIES = [
  'Thanks, sounds good to me.',
  '{day} works for me. See you then.',
  'Got it, thanks for letting me know.',
  'Great, thanks. I\u2019ll take a look and get back to you.',
  'Thanks for the update, that all makes sense.',
  'Perfect, thank you!',
  'Sounds good. {time} on {day} suits me.',
  'Thanks for sending this over. Will reply properly later today.',
  'That works, thanks. Let me know if anything changes.',
];

const fill = (text: string, rng: Rng, name: string) =>
  text.replace(/\{day\}/g, pick(rng, DAYS)).replace(/\{time\}/g, pick(rng, TIMES)).replace(/\{name\}/g, name);

/** "japjyot.singh@x.com" -> "Japjyot"; a display name -> its first word. */
export function firstName(nameOrEmail: string): string {
  const raw = String(nameOrEmail || '').trim();
  const base = raw.includes('@') ? raw.split('@')[0]!.split(/[._\-+0-9]/)[0]! : raw.split(/\s+/)[0]!;
  const word = base.replace(/[^A-Za-z\u00C0-\u024F]/g, '');
  if (word.length < 2 || /^(info|support|hello|contact|admin|team|me|mail|sales|office)$/i.test(word)) return '';
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

export function warmupEmail(rng: Rng, toName: string, fromName: string): { subject: string; text: string } {
  const topic = pick(rng, TOPICS);
  const greeting = toName ? fill(pick(rng, GREETINGS), rng, toName) : pick(rng, ['Hi,', 'Hello,', 'Hi there,']);
  const lines = [greeting, '', fill(pick(rng, topic.bodies), rng, toName)];
  const closer = pick(rng, CLOSERS);
  if (closer) lines.push('', closer);
  const signoff = pick(rng, SIGNOFFS);
  if (fromName) lines.push('', signoff ? `${signoff}\n${fromName}` : fromName);
  return { subject: fill(pick(rng, topic.subjects), rng, toName), text: lines.join('\n') };
}

export function warmupReply(rng: Rng, toName: string, fromName: string): string {
  const lines = [toName ? `Hi ${toName},` : 'Hi,', '', fill(pick(rng, REPLIES), rng, toName)];
  if (fromName) lines.push('', fromName);
  return lines.join('\n');
}
