import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const BRANCH_ID = "22222222-2222-2222-2222-222222222222";

interface DemoAccount {
  email: string;
  password: string;
  full_name: string;
  role: "super_admin" | "hr_admin" | "manager";
  employee_code?: string;
}

const demoAccounts: DemoAccount[] = [
  { email: "admin@stitchline.lk", password: "StitchLine@2026", full_name: "System Administrator", role: "super_admin" },
  { email: "hr@stitchline.lk", password: "StitchLine@2026", full_name: "HR Manager", role: "hr_admin" },
  { email: "supervisor@stitchline.lk", password: "StitchLine@2026", full_name: "Nuwan Perera", role: "manager", employee_code: "EMP-0001" },
];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const results: { email: string; status: string }[] = [];

    for (const account of demoAccounts) {
      const { data: existing } = await admin.auth.admin.listUsers();
      const found = existing.users.find((u) => u.email === account.email);

      let userId: string;

      if (found) {
        userId = found.id;
        results.push({ email: account.email, status: "already exists" });
      } else {
        const { data: created, error } = await admin.auth.admin.createUser({
          email: account.email,
          password: account.password,
          email_confirm: true,
          user_metadata: { full_name: account.full_name },
        });
        if (error) {
          results.push({ email: account.email, status: `error: ${error.message}` });
          continue;
        }
        userId = created.user.id;
        results.push({ email: account.email, status: "created" });
      }

      // Link profile to org + role (upsert)
      let employeeId: string | null = null;
      if (account.employee_code) {
        const { data: emp } = await admin
          .from("employees")
          .select("id")
          .eq("organization_id", ORG_ID)
          .eq("employee_code", account.employee_code)
          .maybeSingle();
        employeeId = emp?.id ?? null;
      }

      const { error: profileError } = await admin.from("profiles").upsert(
        {
          id: userId,
          email: account.email,
          full_name: account.full_name,
          role: account.role,
          organization_id: ORG_ID,
          branch_id: BRANCH_ID,
          employee_id: employeeId,
          is_active: true,
        },
        { onConflict: "id" }
      );

      if (profileError) {
        results.push({ email: account.email, status: `profile error: ${profileError.message}` });
      }
    }

    return new Response(
      JSON.stringify({ success: true, results }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
