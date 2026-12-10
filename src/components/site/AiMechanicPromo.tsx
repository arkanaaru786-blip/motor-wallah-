import { Link } from "@tanstack/react-router";
import { ArrowRight, Stethoscope } from "lucide-react";

/**
 * Homepage entry point for the AI Mechanic.
 *
 * Its own section, after the category grid: nothing under it is re-ordered, so
 * the existing homepage flow keeps its design.
 */
export function AiMechanicPromo() {
  return (
    <section className="mw-ai-promo" aria-labelledby="home-ai-mechanic-title">
      <div className="home-container">
        <div className="mw-ai-promo-panel">
          <div>
            <p className="mw-ai-promo-eyebrow">
              <Stethoscope size={14} /> AI Mechanic
            </p>
            <h2 id="home-ai-mechanic-title">
              Not sure what is wrong with your vehicle?
            </h2>
            <p>
              Send a photo of the damage, a video of the smoke or a recording of the engine sound.
              Get the likely fault, a cost range and the workshop skill it needs — in seconds.
            </p>
          </div>
          <div className="mw-ai-promo-actions">
            <Link to="/ai-mechanic" className="mw-ai-promo-cta">
              Diagnose with AI <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
