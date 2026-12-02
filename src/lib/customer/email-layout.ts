import { escapeHtml } from "@/lib/security/sanitize";

export function emailSections(items: { title: string; text: string }[]) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${items.map((item, i) => `<tr><td width="32" valign="top" style="width:32px;padding:16px 10px 16px 0;color:#73774b;font:600 13px/24px Arial,sans-serif">${String(i + 1).padStart(2, "0")}</td><td style="padding:16px 0;border-bottom:1px solid #e8e3d8"><p style="margin:0 0 5px;color:#24251f;font:700 15px/22px Arial,sans-serif">${escapeHtml(item.title)}</p><p style="margin:0;color:#53564b;font:400 15px/24px Arial,sans-serif">${escapeHtml(item.text)}</p></td></tr>`).join("")}</table>`;
}

/** Presentation tables and inline styles also work in Gmail/Outlook sanitizers. */
export function customerEmailLayout(input: {
  origin: string;
  preheader: string;
  eyebrow: string;
  title: string;
  intro: string;
  actionLabel: string;
  actionUrl: string;
  body: string;
  closing: string;
  pixel?: string;
}) {
  const url = (path: string) => escapeHtml(new URL(path, input.origin).href);
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(input.title)}</title></head><body style="margin:0;padding:0;background:#f8f6ee;color:#24251f"><div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f8f6ee;font-size:1px">${escapeHtml(input.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8f6ee" style="width:100%;background:#f8f6ee"><tr><td align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" align="center"><tr><td><![endif]-->
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#fffdf8" style="width:100%;max-width:600px;background:#fffdf8;border:1px solid #e5dfd1;border-radius:12px">
<tr><td style="padding:28px 28px 22px;border-bottom:1px solid #e8e3d8"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="left" valign="middle"><a href="${url("/")}"><img src="${url("/images/brand/gyvft-logo.png")}" width="100" height="26" alt="GYVFT" style="display:block;width:100px;max-width:100%;height:auto;border:0"></a></td><td align="right" valign="middle"><a href="https://aarla.in"><img src="${url("/images/brand/aarla-logo.png")}" width="78" height="17" alt="Aarla" style="display:block;width:78px;max-width:100%;height:auto;border:0"></a></td></tr></table></td></tr>
<tr><td style="padding:30px 28px 8px"><p style="margin:0 0 10px;color:#73774b;font:700 11px/16px Arial,sans-serif;letter-spacing:1.7px;text-transform:uppercase">${escapeHtml(input.eyebrow)}</p><h1 style="margin:0 0 16px;color:#24251f;font:400 30px/37px Georgia,serif">${escapeHtml(input.title)}</h1><p style="margin:0;color:#53564b;font:400 16px/26px Arial,sans-serif">${escapeHtml(input.intro)}</p></td></tr>
<tr><td style="padding:20px 28px 24px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#b91f2a" style="background:#b91f2a;border-radius:6px;padding:14px 20px"><a href="${escapeHtml(input.actionUrl)}" style="display:block;color:#ffffff;text-decoration:none;font:700 15px/20px Arial,sans-serif">${escapeHtml(input.actionLabel)}</a></td></tr></table></td></tr>
<tr><td style="padding:0 28px">${input.body}</td></tr>
<tr><td style="padding:24px 28px 28px"><p style="margin:0;color:#53564b;font:400 15px/24px Arial,sans-serif">${escapeHtml(input.closing)}</p></td></tr>
<tr><td style="padding:22px 28px;background:#f0efe4;border-top:1px solid #e5dfd1"><p style="margin:0 0 12px;color:#53564b;font:400 14px/22px Arial,sans-serif">Need a hand? Reply to this email.</p><p style="margin:0;color:#737569;font:400 12px/20px Arial,sans-serif">GYVFT by Aarla · Your story. Our telling.<br><a href="${url("/privacy")}" style="color:#737569;text-decoration:underline">Privacy</a> &nbsp;·&nbsp; <a href="${url("/help")}" style="color:#737569;text-decoration:underline">Help</a></p>${input.pixel ? `<img src="${escapeHtml(input.pixel)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">` : ""}</td></tr>
</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
}

export function setupInvitationEmail(
  link: string,
  expiry: string,
  origin: string,
  pixel?: string,
) {
  const subject = "Your GYVFT account is ready to set up";
  const text = `Welcome to GYVFT by Aarla. Your account is ready for your people, occasions, gifts and Aarla benefits. Choose your own password using this secure link. It can be used once and expires on ${expiry}.\n\n${link}\n\nUse the email address this invitation was sent to. Your password is private to you. If you were not expecting this invitation, you can ignore it.`;
  const body = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f0efe4" style="width:100%;background:#f0efe4;border-radius:6px"><tr><td style="padding:16px 18px"><p style="margin:0 0 5px;color:#24251f;font:700 14px/22px Arial,sans-serif">Your invitation link</p><p style="margin:0;color:#53564b;font:400 14px/22px Arial,sans-serif">Use this email address to sign in and choose your own password. The link works once and expires on <strong>${escapeHtml(expiry)}</strong>.</p></td></tr></table>`;
  return {
    subject,
    text,
    html: customerEmailLayout({
      origin,
      preheader:
        "Your account is ready. Choose a password and make yourself at home.",
      eyebrow: "Your account invitation",
      title: "Your GYVFT is ready.",
      intro:
        "One place for your people, important days and thoughtful gifts—with Aarla to help bring them to life.",
      actionLabel: "Set up my GYVFT account",
      actionUrl: link,
      body,
      closing:
        "Your password is private to you. If you weren’t expecting this invitation, you can simply ignore it.",
      pixel,
    }),
  };
}
