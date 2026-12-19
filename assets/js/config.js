// The anon key is PUBLIC by design (row-level security protects the data).
// NEVER put the service_role key in any frontend file.
// Web Push public key (from `npx web-push generate-vapid-keys`). Public by design; the PRIVATE key never goes here.
export const VAPID_PUBLIC_KEY = "BNRCsb2UzHS-FAVJji_S5scsf2PoJvm2KjGhjkflsjfh1wf-ZO0Fhohd9Hy_EeAu2MWs0HYKrE4bH79T-VyuIEo";
export const SUPABASE_URL = "https://brtadarvfutpxyslvxhb.supabase.co";
export const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJydGFkYXJ2ZnV0cHh5c2x2eGhiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxNjY5ODIsImV4cCI6MjExMjc0Mjk4Mn0.BNvLB7cfn3Vgqsk9r24rAouJzzEMgzxkfpeS7A3GNdo";
