#!/usr/bin/env python3
"""
XEsync Rowing email queue worker.

Reads pending rows from xesync.email_queue and sends them via SMTP
(STARTTLS + AUTH when SMTP_USER is set — e.g. ZeptoMail; plain unauthenticated
relay otherwise). Run from cron every minute.

Configuration via /etc/xesync/mail.env:

  PG_DSN=postgresql://xesync_worker:password@localhost:5432/xesync
  SMTP_HOST=smtp.zeptomail.eu
  SMTP_PORT=587
  SMTP_USER=emailapikey
  SMTP_PASS=<Zepto send-mail token>
  SMTP_FROM=XEsync Rowing <noreply@intarynx.com>

The From address is read from the database (xesync.email_from()) so the
mail, the SQL and the site cannot disagree about it; SMTP_FROM is only
the fallback.
"""

import os
import sys
import smtplib
import logging
from email.message import EmailMessage

import psycopg


# ── Config ──────────────────────────────────────────────────────────────────
def load_env_file(path):
    if not os.path.isfile(path):
        return
    with open(path) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            k, v = line.split('=', 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


load_env_file('/etc/xesync/mail.env')

PG_DSN     = os.environ['PG_DSN']
SMTP_HOST  = os.environ.get('SMTP_HOST', 'localhost')
SMTP_PORT  = int(os.environ.get('SMTP_PORT', '25'))
SMTP_USER  = os.environ.get('SMTP_USER', '')
SMTP_PASS  = os.environ.get('SMTP_PASS', '')
SMTP_FROM  = os.environ.get('SMTP_FROM', 'XEsync Rowing <noreply@intarynx.com>')
BATCH_SIZE = int(os.environ.get('BATCH_SIZE', '20'))


logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s %(levelname)s %(message)s',
)
log = logging.getLogger('mail_worker')


# ── Sender ───────────────────────────────────────────────────────────────────
def sender_address(conn, fallback):
    """The From address the database publishes (xesync.email_from()).

    The site, the SQL and the mail all have to say the same thing: a
    verification mail that comes from another domain than the one the
    account was made on is what lands in the spam folder.
    """
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT xesync.email_from()')
            row = cur.fetchone()
        if row and row[0]:
            return row[0]
    except Exception as e:
        log.warning('Could not read xesync.email_from(), using %s: %s', fallback, e)
    return fallback


# ── Main ────────────────────────────────────────────────────────────────────
def main():
    with psycopg.connect(PG_DSN) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, to_addr, subject, body "
                "FROM xesync.email_queue_claim(%s)",
                (BATCH_SIZE,)
            )
            rows = cur.fetchall()
        # email_queue_claim() stamps claimed_at on these rows so a worker run
        # that overlaps the next minute's cron tick won't claim them again -
        # that only holds if the stamp is committed now, before the SMTP
        # round-trips below, rather than left pending on this connection.
        conn.commit()

        if not rows:
            return

        log.info('Claimed %d email(s) to send', len(rows))

        msg_from = sender_address(conn, SMTP_FROM)

        smtp = None
        try:
            smtp = smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=20)
            smtp.ehlo()
            if SMTP_USER:
                smtp.starttls()
                smtp.ehlo()
                smtp.login(SMTP_USER, SMTP_PASS)

            for qid, to_addr, subject, body in rows:
                try:
                    msg = EmailMessage()
                    msg['From']    = msg_from
                    msg['To']      = to_addr
                    msg['Subject'] = subject
                    msg.set_content(body)
                    smtp.send_message(msg)

                    with conn.cursor() as cur:
                        cur.execute("SELECT xesync.email_queue_mark_sent(%s)", (qid,))
                    conn.commit()
                    log.info('Sent #%s → %s', qid, to_addr)

                except Exception as e:
                    err = str(e)[:500]
                    log.warning('Failed #%s → %s: %s', qid, to_addr, err)
                    with conn.cursor() as cur:
                        cur.execute(
                            "SELECT xesync.email_queue_mark_failed(%s, %s)",
                            (qid, err)
                        )
                    conn.commit()
        finally:
            if smtp is not None:
                try:
                    smtp.quit()
                except Exception:
                    pass


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        log.error('Worker crashed: %s', e)
        sys.exit(1)
