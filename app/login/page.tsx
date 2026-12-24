import { LoginForm } from "./form.tsx";
import { PasskeyButton } from "./passkey-button.tsx";
import { Logo } from "../_components/icons.tsx";
import { hasPasskeys } from "@/lib/passkeys.ts";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; password?: string }> }) {
  const { next, password } = await searchParams;
  const passkeys = await hasPasskeys();
  return (
    <main className="login-wrap">
      <div className="login">
        <Logo size={34} />
        <h1>Audit Radar</h1>
        <p>Private lead tracker. {passkeys ? "Sign in with Windows Hello or your password." : "Enter your password to continue."}</p>
        {passkeys ? <PasskeyButton next={next ?? "/"} auto={password === undefined} /> : null}
        <LoginForm next={next ?? "/"} secondary={passkeys} />
      </div>
    </main>
  );
}
