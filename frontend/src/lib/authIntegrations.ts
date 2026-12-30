export type OtpProvider =
  | "MSG91"
  | "Fast2SMS"
  | "Twilio"
  | "Meta WhatsApp Cloud"
  | "Demo/Test OTP";

export type EmailProvider = "SMTP / Gmail App Password" | "Resend API";

export type AuthIntegrationsSettings = {
  mode: "test" | "live";
  google_client_id: string;
  google_client_secret: string;
  google_login_enabled: boolean;
  otp_provider: OtpProvider;
  whatsapp_provider: "Meta WhatsApp Cloud" | "Twilio";
  whatsapp_api_key: string;
  whatsapp_template_id: string;
  whatsapp_phone_number_id: string;
  whatsapp_sender_id: string;
  whatsapp_otp_enabled: boolean;
  sms_api_key: string;
  sms_sender_id: string;
  dlt_template_id: string;
  sms_otp_enabled: boolean;
  twilio_account_sid: string;
  email_otp_enabled: boolean;
  email_provider: EmailProvider;
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  smtp_pass: string;
  smtp_from_email: string;
  smtp_from_name: string;
  resend_api_key: string;
};

export type AdminAuthIntegrationsSettings = Partial<AuthIntegrationsSettings> & {
  google_client_secret_configured?: boolean;
  whatsapp_api_key_configured?: boolean;
  sms_api_key_configured?: boolean;
  smtp_pass_configured?: boolean;
  resend_api_key_configured?: boolean;
  production_mode_locked?: boolean;
};

export const DEFAULT_AUTH_INTEGRATIONS: AuthIntegrationsSettings = {
  mode: "live",
  google_client_id: "",
  google_client_secret: "",
  google_login_enabled: false,
  otp_provider: "Demo/Test OTP",
  whatsapp_provider: "Meta WhatsApp Cloud",
  whatsapp_api_key: "",
  whatsapp_template_id: "",
  whatsapp_phone_number_id: "",
  whatsapp_sender_id: "",
  whatsapp_otp_enabled: false,
  sms_api_key: "",
  sms_sender_id: "",
  dlt_template_id: "",
  sms_otp_enabled: false,
  twilio_account_sid: "",
  email_otp_enabled: true,
  email_provider: "SMTP / Gmail App Password",
  smtp_host: "",
  smtp_port: 587,
  smtp_user: "",
  smtp_pass: "",
  smtp_from_email: "",
  smtp_from_name: "KapaGlobal",
  resend_api_key: "",
};
