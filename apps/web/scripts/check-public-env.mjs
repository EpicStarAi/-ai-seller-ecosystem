// Guard: NEXT_PUBLIC_* variables are inlined into the client bundle at build time.
// Building without them produces a bundle that throws
// "Supabase public environment variables are not configured." in the browser.
const required = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
];

const missing = required.filter((name) => !process.env[name]?.trim());

if (missing.length === 0) process.exit(0);

console.error(
  [
    "",
    "BUILD ABORTED: missing public environment variables: " + missing.join(", "),
    "NEXT_PUBLIC_* values are baked into the client bundle during build,",
    "so a build without them ships a broken frontend.",
    "",
    "Build with the production wrapper instead of plain npm run build:",
    "  cd /opt/ai-seller-ci/apps/web && ./build-production.sh",
    "",
  ].join("\n"),
);
process.exit(1);
