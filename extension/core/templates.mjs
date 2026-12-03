import { disclaimer } from './scan.mjs';

export function emailTemplate(findings, mode = 'negotiate') {
  const excerpts = findings.map(item => `[${item.category}]\n“${item.quote}”`).join('\n\n');
  const proposals = [...new Set(findings.map(item => item.request))].map(request => `- ${request}`).join('\n');
  const modes = {
    negotiate: ['Requested changes to [agreement]', `Before signing, could we revise the following terms?\n\n${proposals}`],
    redline: ['Proposed redlines for [agreement]', `Please update the clauses quoted below using these drafting instructions and return a marked-up copy.\n\n${proposals}`],
    optout: ['Notice of [non-renewal / cancellation / opt-out] for [agreement]', 'This is my written notice to [select one action] for [account or agreement ID], effective [date]. Please confirm receipt, the effective date, and any remaining balance in writing.'],
  };
  if (!Object.hasOwn(modes, mode)) throw new RangeError('Unknown template mode.');
  const [subject, body] = modes[mode];
  return `Subject: ${subject}\n\nHello [recipient],\n\n${body}\n\nRelevant contract language\n\n${excerpts}\n\nThank you,\n[name]`;
}

export const templateNote = `${disclaimer}. Before sending, verify the recipient, delivery method, eligibility, and deadline in your agreement.`;
