# Legal pages

Templates (German) for the legal notice (Impressum) and the privacy policy of a
public SlopeScape instance
([ADR-0034](../../specs/adr/0034-operator-legal-pages.md)). Copy them into the
directory `LEGAL_DIR` (Docker: `/data/legal` in the data volume), fill in the
placeholders in square brackets and adapt them to your setup (hosting, reverse
proxy, log retention). The app links a page only while its file exists; edits
apply without a restart.

| File              | Served at             |
| ----------------- | --------------------- |
| `legal-notice.md` | `/legal/legal-notice` |
| `privacy.md`      | `/legal/privacy`      |

The templates describe the app as it is (no cookies, no tracking, all data
loaded through the own server) but are not legal advice.
