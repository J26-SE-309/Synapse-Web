"""The platform's emails (a password reset link), sent through the SMTP account in gateway/.env (SMTP_*).

Without SMTP_HOST nothing is sent: the message is written to the gateway's log instead, so a reset still works on a
developer's machine (`docker compose logs gateway`). Never leave it that way where others sign in, since the log
then holds working reset links.
"""

import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.config import get_settings

log = logging.getLogger(__name__)


def send(to: str, subject: str, body: str) -> bool:
    """True once the SMTP server accepted the message. Runs after the response is sent (a background task), so a
    slow or failing server never delays or reveals anything to whoever asked."""
    settings = get_settings()
    if not settings.smtp_host:
        log.warning("Email is not set up (SMTP_HOST in gateway/.env), so this message was not sent:\nTo: %s\n"
                    "Subject: %s\n\n%s", to, subject, body)
        return False
    message = EmailMessage()
    message["From"] = settings.smtp_from or settings.smtp_user or f"synapse@{settings.smtp_host}"
    message["To"] = to
    message["Subject"] = subject
    message.set_content(body)
    context = ssl.create_default_context()
    try:
        if settings.smtp_port == 465:
            server: smtplib.SMTP = smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=20, context=context)
        else:
            server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20)
        with server:
            if settings.smtp_port != 465 and settings.smtp_starttls:
                server.starttls(context=context)
            if settings.smtp_user:
                server.login(settings.smtp_user, settings.smtp_password or "")
            server.send_message(message)
        return True
    except (OSError, smtplib.SMTPException):
        log.exception("The email to %s could not be sent", to)
        return False
