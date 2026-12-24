import { LoginForm } from "./form.tsx";
import { Logo } from "../_components/icons.tsx";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <main className="login-wrap">
      <div className="login">
        <Logo size={34} />
        <h1>Audit Radar</h1>
        <p>Private lead tracker. Enter your password to continue.</p>
        <LoginForm next={next ?? "/"} />
      </div>
    </main>
  );
}
