export interface SendOtpEmailParams {
  toEmail: string;
  otp: string;
  expiryMinutes?: number;
}

export async function sendSignupOtpEmail({
  toEmail,
  otp,
  expiryMinutes = 10,
}: SendOtpEmailParams): Promise<void> {
  const apiKey = (process.env.BREVO_API_KEY || "").trim();
  const senderEmail = (process.env.BREVO_SENDER_EMAIL || "").trim();
  const senderName = (process.env.BREVO_SENDER_NAME || "CableKhata").trim();

  if (!apiKey || !senderEmail) {
    throw new Error("Email service is not configured on the server.");
  }

  const htmlContent = `
  <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 480px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
    <div style="background: #0F2A44; padding: 20px 24px; color: #ffffff;">
      <h2 style="margin: 0; font-size: 18px; font-weight: 700;">CableKhata Verification</h2>
      <p style="margin: 4px 0 0; font-size: 12px; color: #99f6e4;">Operator Account Registration</p>
    </div>
    <div style="padding: 24px; color: #0f172a;">
      <p style="margin: 0 0 12px; font-size: 14px; line-height: 1.5;">
        Enter this 6-digit code in the CableKhata app to verify your email and create your account:
      </p>
      <div style="margin: 18px 0; padding: 16px; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 12px; text-align: center;">
        <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #0f2a44; font-family: monospace;">${otp}</span>
      </div>
      <p style="margin: 0 0 8px; font-size: 12.5px; color: #475569;">
        This code expires in <strong>${expiryMinutes} minutes</strong>.
      </p>
      <p style="margin: 0; font-size: 12px; color: #94a3b8;">
        If you did not request this code, you can safely ignore this email.
      </p>
    </div>
  </div>`;

  const textContent = `Your CableKhata verification code is: ${otp}\n\nThis code expires in ${expiryMinutes} minutes. If you did not request this code, ignore this email.`;

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: toEmail }],
      subject: `${otp} is your CableKhata verification code`,
      htmlContent,
      textContent,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Brevo delivery failed (${res.status}): ${errText.slice(0, 200)}`);
  }
}
