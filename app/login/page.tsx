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
    <main className="login-wrap" data-theme="dark">
      <RadarWallpaper />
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

const SWEEP_SECONDS = 10;
// x, y, radius
const BLIPS: [number, number, number][] = [
  [212, -148, 4.5], [-305, -92, 2.5], [-140, 236, 3.5], [366, 188, 5.5], [92, 352, 2], [-420, 300, 3], [470, -330, 4],
  [40, -300, 2.5], [-250, -260, 5], [-560, -180, 3], [620, -60, 2], [280, 40, 3.5], [540, 330, 4.5], [250, 420, 2.5],
  [-30, 440, 3], [-330, 120, 6], [-640, 60, 2], [-520, -380, 3.5], [180, -420, 2.5], [690, 260, 4], [-240, 400, 3],
];
// The sweep starts pointing up and turns clockwise, so a blip lights when the beam reaches its bearing.
const blipDelay = (x: number, y: number) => {
  const bearing = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
  return (bearing / 360) * SWEEP_SECONDS;
};

function RadarWallpaper() {
  const rings = [90, 180, 270, 360, 450, 540, 630, 720];
  return (
    <div className="radar" aria-hidden="true" style={{ "--sweep": `${SWEEP_SECONDS}s` } as React.CSSProperties}>
      <svg viewBox="-800 -500 1600 1000" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="radar-glow">
            <stop offset="0" stopColor="#b5f23d" stopOpacity="0.07" />
            <stop offset="1" stopColor="#b5f23d" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle r="720" fill="url(#radar-glow)" />
        <g fill="none" stroke="#b5f23d">
          {rings.map((r, i) => <circle key={r} r={r} strokeOpacity={i % 2 ? 0.05 : 0.09} />)}
          <line x1="-800" x2="800" strokeOpacity="0.06" />
          <line y1="-800" y2="800" strokeOpacity="0.06" />
          <line x1="-566" y1="-566" x2="566" y2="566" strokeOpacity="0.035" />
          <line x1="-566" y1="566" x2="566" y2="-566" strokeOpacity="0.035" />
          {Array.from({ length: 72 }, (_, i) => {
            const a = (i * 5 * Math.PI) / 180, long = i % 3 === 0;
            const r1 = 720, r2 = long ? 700 : 710;
            return <line key={i} x1={r1 * Math.cos(a)} y1={r1 * Math.sin(a)} x2={r2 * Math.cos(a)} y2={r2 * Math.sin(a)} strokeOpacity="0.12" />;
          })}
        </g>
        {BLIPS.map(([x, y, r], i) => {
          const delay = { animationDelay: `${blipDelay(x, y).toFixed(2)}s` };
          return (
            <g key={i}>
              <circle className="ping" cx={x} cy={y} r={r + 0.5} style={delay} />
              <circle className="blip" cx={x} cy={y} r={r} style={delay} />
            </g>
          );
        })}
      </svg>
      <div className="radar-sweep" />
      <div className="radar-vignette" />
    </div>
  );
}
