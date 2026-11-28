import { useEffect, useRef } from 'react';
import { ArrowRight, Mic } from 'lucide-react';
import 'lenis/dist/lenis.css';
import '../home.css';
import { startHero } from '../home/heroScene';
import { Swirl } from './Sidebar';

export function Home() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => (root.current ? startHero(root.current) : undefined), []);

  return (
    <div className="home" ref={root}>
      <header className="h-nav">
        <a className="h-brand" href="#/" aria-label="Conduit home">
          <Swirl />
          Conduit
        </a>
        <nav className="h-links" aria-label="Main">
          <a className="h-txt" href="#how" data-glide="#how">How it works</a>
          <a className="h-txt" href="#/app">The fleet</a>
          <a className="h-pill h-pill--ink" href="#/app">Open dashboard</a>
        </nav>
      </header>

      <main>
        <section className="h-stage" data-stage aria-labelledby="hero-title">
          <div className="h-pin">
            <div className="h-frame" data-frame>
              <svg
                className="h-scene"
                data-scene
                role="img"
                aria-label="A hand-drawn phone says a task out loud. The task folds into a paper plane, loops over to the master computer, splits into three slips and lands on three machines, which tick it off."
              />
              <div className="h-copy">
                <p className="h-eyebrow"><i aria-hidden="true" />Conduit · talk to your machines</p>
                <h1 id="hero-title">
                  Say it on a <em>walk.</em>
                  <br />
                  It's <span className="h-hl"><span className="h-hl-mark" data-hl />done</span> before
                  <br />
                  you're home.
                </h1>
                <p className="h-lede">
                  Tell Conduit what you need. The master computer sizes the job and hands it to the right machine through
                  Cloudflare: big work to the strong one, small work to the rest.
                </p>
                <p className="h-lede h-lede--short">Speak a task. Your machines split it up and get it done.</p>
                <div className="h-ctas">
                  <a className="h-pill h-pill--ink" href="#/app">
                    <Mic aria-hidden="true" />
                    Start talking
                  </a>
                  <a className="h-pill h-pill--ghost" href="#how" data-glide="#how">How it works</a>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="h-after" id="how" aria-labelledby="how-title">
          <h2 id="how-title" className="reveal">Five machines. <em>One</em> voice.</h2>
          <ol className="h-steps">
            <li className="reveal"><span className="n">1.</span><h3>You say it</h3><p>Talk or type from your phone. "Cut the launch video, caption it, send it to the team."</p></li>
            <li className="reveal"><span className="n">2.</span><h3>The MC sizes it</h3><p>The master computer splits the job into big, medium and small tasks.</p></li>
            <li className="reveal"><span className="n">3.</span><h3>Your fleet does it</h3><p>Each piece goes to the machine strong enough for it. You see every one live.</p></li>
          </ol>

          <a className="h-enter reveal" href="#/app">
            <span className="h-enter-note">see who's busy right now</span>
            <span className="h-pill h-pill--lime">Open the dashboard <ArrowRight aria-hidden="true" /></span>
          </a>

          <footer className="h-foot">
            <span className="hand">Conduit</span>
            <span>Runs on your own machines, connected through Cloudflare.</span>
          </footer>
        </section>
      </main>
    </div>
  );
}
