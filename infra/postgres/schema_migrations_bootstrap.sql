-- Bootstrap the migration ledger on a database that was migrated by hand.
-- Run once in the Supabase SQL Editor, then use infra/postgres/migrate.sh afterwards.
create table if not exists public.schema_migrations (
  version     text primary key,
  name        text not null,
  checksum    text not null,
  applied_at  timestamptz not null default now(),
  applied_by  text not null default current_user
);
comment on table public.schema_migrations is 'Applied database migrations: one row per file in infra/postgres/migrations';
insert into public.schema_migrations (version, name, checksum) values ('000', '000_runtime_role.sql', '5b06413442c8a9634892a66533605046e138c83602a62a2a95985f21c61a4df8') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('001', '001_initial.sql', '75dfe59fd71942d351c417b3d31c9252510a04daa88363e359a46d851c7247f5') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('002', '002_identity_rls.sql', '9154d92d7aa8626abd788927a85cbf7730cc136da98eff4b822dcdf981c67da3') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('003', '003_integrations_security.sql', '40e22141a716e97ccb625c0ce301884385b595befac3d05f05a528d9695010a7') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('004', '004_content_sources.sql', 'ee31443f2493a934bbd3823a4fe8c2880c356a937fd25ca3f7052e9db9733f6e') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('005', '005_telegram_content_intake.sql', '40f158368b63065c253fb209e4f36c640335fb819e7cdb4980ee6ac5bb361b4f') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('006', '006_telegram_campaigns_optin.sql', '0f19e7713509c1d1a76acd0aa9afde0cf9b772bf507b7f4a9c0feed76c11c82e') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('007', '007_baseline_autoposting.sql', '1da96c550385ba495262d24dbae9cdbaa4056dba1b1b02aef4cc7842acb327ee') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('008', '008_harden_listener_rpcs.sql', '6b08e69f94f8b7cee338d903b9994de924c65411e522f241a33cdcde8985709b') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('009', '009_donor_access_status_membership_unverified.sql', '322a2f0a25c8f731f1138be581f6486f1f9479c65d8169bb2d04fd67311b1c99') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('010', '010_flow_post_buttons.sql', '9b96918bf44363fdcb3d3922d2708e2715ca1dc5f7c657a6eb23cda5e3f24276') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('011', '011_autoposting_posts.sql', 'e4c86a70f8ddd7fcbfa9cdab4ed2d70a9af45d4f6f7b12ffd450c17094cc5187') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('012', '012_user_prompts.sql', 'e51f838c68b45efe71899f7660b238855669d6f7ee9197c65564f502b63729be') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('013', '013_auto_publish_queue.sql', 'c9c7ee317b1095ea06c723e1ba5fbadc5f462ed623d170e2d177d86518fc6892') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('014', '014_bot_autoreplies.sql', 'e467bca607e6aa8227f4cacab66d0485cdde3f9dec5e562e3c80bab3835cfcc7') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('015', '015_multi_telegram_bot_channels.sql', '71d1e49254f80c40dc13bfe5b6e899c143d4ae527dca5ccd19092c55d515c031') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('016', '016_traffic_referrals_giveaways.sql', '1fb23c46ed0ab23b032cd307e5a62a03c5d34a3c9cc65683dea5edcb5766652d') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('017', '017_publish_claim.sql', '683abcb1a678a4937113019a5456d4184672c419e8602b7b6d23a5d4dad3fccd') on conflict (version) do nothing;
insert into public.schema_migrations (version, name, checksum) values ('018', '018_broadcasts_funnels.sql', 'c56897d793d7b865745e7b5a44783a841423e9f9226956c2ad74219733a77c53') on conflict (version) do nothing;
