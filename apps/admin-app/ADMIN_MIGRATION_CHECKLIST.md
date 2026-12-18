# Admin screen migration checklist

Source: Stitch export in `stitch_lokal_marketplace_ai_powered_customer_experience_ai_powered_customer`.
Each original `code.html` is copied to `public/stitch-admin/` and rendered as the route's screen content. The original source folders are not modified. The app copies link to locally compiled Tailwind CSS instead of relying on the source CDN script.

| # | Screen | Route | Source UI | Status |
|---:|---|---|---|---|
| 01 | Admin Overview Dashboard | `/admin/dashboard` | `adm_01_overview_dashboard` | Complete |
| 02 | Customer Management | `/admin/customers` | `adm_02_customer_management` | Complete |
| 03 | Provider/Worker Management | `/admin/freelancers` | `adm_03_provider_worker_management` | Complete |
| 04 | Business Management | `/admin/businesses` | `adm_04_business_management` | Complete |
| 05 | Verification Queue | `/admin/verification` | `adm_05_verification_queue` | Complete |
| 06 | Private Document Review | `/admin/documents/:documentId` | `adm_06_private_document_review` | Complete |
| 07 | Categories & Subcategories | `/admin/categories` | `adm_07_categories_subcategories` | Complete |
| 08 | Skills & Service Attributes | `/admin/categories/attributes` | `adm_08_skills_service_attributes` | Complete |
| 09 | Cities, Localities & Pincodes | `/admin/localities` | `adm_09_cities_localities_pincodes` | Complete |
| 10 | Service Booking Configuration | `/admin/config/booking` | `adm_10_service_booking_config` | Complete |
| 11 | Booking Operations List | `/admin/bookings` | `adm_11_booking_operations_list` | Complete |
| 12 | Booking Detail & Intervention | `/admin/bookings/:bookingId` | `adm_12_booking_detail_intervention` | Complete |
| 15 | Payment Transactions | `/admin/payments` | `adm_15_payment_transactions` | Complete |
| 16 | Refunds & Chargebacks | `/admin/refunds` | `adm_16_refunds_chargebacks` | Complete |
| 17 | Commissions & Platform Fees | `/admin/fees` | `adm_17_commissions_platform_fees` | Complete |
| 18 | Subscriptions & Entitlements | `/admin/subscriptions` | `adm_18_subscriptions_entitlements` | Complete |
| 19 | Payouts & Settlements | `/admin/payouts` | `adm_19_payouts_settlements` | Complete |
| 20 | Promotions & Featured Placements | `/admin/promotions` | `adm_20_promotions_featured_placements` | Complete |
| 21 | Reviews & Moderation | `/admin/moderation` | `adm_21_reviews_listing_moderation` | Complete |
| 22 | Support Queue | `/admin/support` | `adm_22_support_queue` | Complete |
| 23 | Disputes | `/admin/disputes` | `adm_23_disputes` | Complete |
| 24 | CMS | `/admin/cms` | `adm_24_cms` | Complete |
| 25 | Notification Templates & Delivery | `/admin/notifications` | `adm_25_notification_templates_delivery` | Complete |
| 26 | Analytics | `/admin/analytics` | `adm_26_analytics` | Complete |
| 27 | Reports & Export Logs | `/admin/reports` | `adm_27_reports_export_logs` | Complete |
| 28 | Roles & Permissions | `/admin/roles` | `adm_28_roles_permissions` | Complete |
| 29 | Audit Logs | `/admin/audit` | `adm_29_audit_log` | Complete |
| 30 | Risk & Operational Alerts | `/admin/risk` | `adm_30_risk_operational_alerts` | Complete |
| 31 | Platform Settings & Integrations | `/admin/settings` | `adm_31_platform_settings_integrations` | Complete |
| 32 | Compliance Register | `/admin/compliance` | `adm_32_compliance_register` | Complete |

The export intentionally contains no `adm_13` or `adm_14` screen; the corresponding quotation-comparison and open-job features are excluded by the handoff. This checklist covers the 30 available Admin screens.

The Stitch documents define their own sidebars and page headers; these are left intact instead of drawing a second React sidebar/header over them. Same-origin `/admin/` links in the app copies are intercepted by `frame-navigation.js` and navigate the parent page to the destination (including query strings and hashes). This is a full-page navigation, not a React Router client-side transition. Existing embedded interactions remain active; additional search, table sorting, CSV exports, confirmation prompts, and mock-action persistence are handled at the frame boundary.

All action records are frontend-only demo data stored in browser local storage. No backend integration is configured.

The handoff describes Admin as a desktop operations panel, and none of the 30 source screens defines responsive breakpoint classes. All screens were checked without page-level horizontal overflow at 1280px and 1440px. Narrower layouts were not invented; the original desktop composition can overflow at tablet/mobile widths.

The source HTML references four Google-hosted provider/customer images but does not include local copies. Those URLs redirect to Google sign-in in this environment, so the existing references and alt text are retained rather than substituting unrelated images.

## Final QA — 2026-12-16

- **Production build:** Passed (`npm run build`; Vite transformed 48 modules). The only build message was the non-blocking outdated Browserslist database warning.
- **Routes and screen navigation:** All 30 configured routes, including parameterized document and booking details, loaded. The sidebar links were click-dispatched across all 30 screens (39 distinct label/destination entries); all 12 Dashboard sidebar items passed. One internal Admin link was click-dispatched from each embedded screen; 30/30 reached the expected route.
- **Frame bridge:** After correcting the initial-blank-document race, the interaction bridge attached on all 30 screens.
- **Interactions:** Customer search, provider and verification tabs/filters, table sorting, CSV mock-export action, and a confirmation-gated “Publish Rules” action were exercised. Mock actions were recorded in local storage. The CSV action produced a 354-byte Blob and the named `lokal-market-admin-export.csv` download anchor; the browser harness did not expose a final download event.
- **Forms:** The supplied screens use controls and action buttons rather than semantic `<form>` elements. The booking-configuration screen has six inputs/selects and no required fields; “Publish Rules” validation/confirmation was exercised. No form submits to a backend.
- **Console and network:** No page or console errors occurred during valid-route smoke tests. Four unique source image URLs at `lh3.googleusercontent.com` failed with `net::ERR_BLOCKED_BY_ORB`; these are the remote images noted above. No other failed requests were observed in the monitored screen.
- **Fonts and icons:** Open Sans, Plus Jakarta Sans, Noto Sans Devanagari, Noto Sans Gujarati, and Material Symbols Outlined loaded when requested. Material Symbols rendered on the inspected screens.
- **Responsive widths:** All 30 screens had no horizontal overflow at 1280px or 1440px. At 390px, the parent page had no overflow, but the embedded Stitch document overflowed horizontally on all 30 screens. The exports are desktop-oriented and contain no responsive breakpoint classes; no redesign was added during QA.
- **Original exports:** All 30 original `code.html` files remain in the separate Stitch export tree; the app uses separate copies. QA did not write to the original export tree.

## Integration audit — 2026-12-18

The Stitch HTML and Tailwind/CSS remain unchanged. The React frame boundary now uses the central `/api` client for session and authenticated data operations.

- Dashboard, analytics, customers, workers/businesses, verification, categories/attributes, localities, services, bookings, payments, refunds, commissions, payouts, settlements, support, reviews, notifications, reports, roles, audit, subscriptions, promotions, CMS, risk alerts, settings, and compliance have live API sources or explicit live-action handlers.
- LocalStorage mock action persistence and mock action data helpers have been removed.
- Live list screens show loading/error/empty states and replace static example rows when API data is available.
- Parameterized document and booking detail screens require a real ObjectId route and no longer present a demo action as a successful live operation.
- CSV and report exports are generated from live API responses.
- Mutation buttons call the backend and refresh affected API data; API failures are shown in the existing screen status region.

### Remaining workflow considerations

Screens that depend on external provider/configuration values require production secrets and configured Cloudinary, MongoDB Atlas, password-reset delivery, and merchant-account values. The UI does not execute real payment or payout provider transfers. Real monetary operations require administrator-entered gateway/UTR references and still follow ledger/idempotency safeguards.
