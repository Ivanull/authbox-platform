/**
 * otp.generator.ts — Verification-module helpers built on the shared OTP utilities.
 *
 * Re-exports the core OTP primitives so that verification code only needs to
 * import from this file. Adds channel-specific message formatting so that
 * the service layer stays free of presentation concerns.
 *
 * HTML email template notes:
 *   - Inline styles only — external stylesheets are stripped by most email clients.
 *   - Table-based layout for Outlook compatibility.
 *   - The OTP code uses a monospace font and generous letter-spacing so that
 *     users can read it at a glance without misreading similar characters.
 *   - No tracking pixels or external resources that could trigger spam filters.
 */

export { generateOtp, hashOtp, verifyOtp } from '../../shared/utils/otp.js';

// ---------------------------------------------------------------------------
// Channel-specific message formatting
// ---------------------------------------------------------------------------

export interface OtpEmailContent {
  subject: string;
  html: string;
  text: string;
}

/**
 * Formats an OTP message for the target delivery channel.
 *
 * @param channel     'sms' or 'email'
 * @param otp         The plaintext OTP code (will appear verbatim in the message)
 * @param tenantName  Display name of the tenant, used to brand the message
 * @returns           For SMS: a plain string. For email: an OtpEmailContent object.
 */
export function generateOtpMessage(channel: 'sms', otp: string, tenantName: string): string;
export function generateOtpMessage(
  channel: 'email',
  otp: string,
  tenantName: string,
): OtpEmailContent;
export function generateOtpMessage(
  channel: 'sms' | 'email',
  otp: string,
  tenantName: string,
): string | OtpEmailContent {
  if (channel === 'sms') {
    return buildSmsMessage(otp, tenantName);
  }
  return buildEmailMessage(otp, tenantName);
}

// ---------------------------------------------------------------------------
// SMS
// ---------------------------------------------------------------------------

function buildSmsMessage(otp: string, tenantName: string): string {
  return `Your ${tenantName} verification code is: ${otp}. It expires in 10 minutes. Do not share this code with anyone.`;
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

function buildEmailMessage(otp: string, tenantName: string): OtpEmailContent {
  const subject = `${tenantName} - Verification Code`;

  // Plain-text version — always included for accessibility and spam-filter
  // compatibility. Clients that cannot render HTML fall back to this.
  const text = [
    `Your ${tenantName} verification code`,
    '',
    `Code: ${otp}`,
    '',
    'This code expires in 10 minutes.',
    'If you did not request this code, you can safely ignore this email.',
    '',
    `— The ${tenantName} Team`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 0;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.1);">

          <!-- Header -->
          <tr>
            <td style="background-color:#18181b;padding:24px 40px;">
              <p style="margin:0;font-size:20px;font-weight:600;color:#ffffff;letter-spacing:-0.3px;">
                ${escapeHtml(tenantName)}
              </p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:40px 40px 32px;">
              <h1 style="margin:0 0 8px;font-size:24px;font-weight:600;color:#18181b;letter-spacing:-0.4px;">
                Your verification code
              </h1>
              <p style="margin:0 0 32px;font-size:16px;color:#71717a;line-height:1.5;">
                Enter the code below to verify your identity.
                This code expires in <strong>10 minutes</strong>.
              </p>

              <!-- OTP code block -->
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 32px;">
                <tr>
                  <td style="background-color:#f4f4f5;border-radius:8px;padding:20px 36px;text-align:center;">
                    <span style="font-family:'Courier New',Courier,monospace;font-size:36px;font-weight:700;color:#18181b;letter-spacing:8px;display:block;">
                      ${escapeHtml(otp)}
                    </span>
                  </td>
                </tr>
              </table>

              <p style="margin:0;font-size:14px;color:#a1a1aa;line-height:1.5;">
                If you did not request this code, you can safely ignore this email.
                Do not share this code with anyone — ${escapeHtml(tenantName)} will
                never ask for it.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#fafafa;padding:20px 40px;border-top:1px solid #e4e4e7;">
              <p style="margin:0;font-size:12px;color:#a1a1aa;text-align:center;">
                &copy; ${new Date().getFullYear()} ${escapeHtml(tenantName)}.
                This is an automated message — please do not reply.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}

// ---------------------------------------------------------------------------
// Security helper
// ---------------------------------------------------------------------------

/** Minimal HTML entity escaping to prevent XSS in dynamic email content. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}
