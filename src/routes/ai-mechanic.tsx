import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bike,
  Bus,
  Camera,
  Car,
  CarTaxiFront,
  CheckCircle2,
  Loader2,
  Mic,
  RotateCcw,
  Sparkles,
  Square,
  Stethoscope,
  Tractor,
  Trash2,
  Truck,
  Upload,
  Video,
  Wrench,
} from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { currentCustomer } from "@/lib/account-store";
import {
  MEDIA_RULES,
  VEHICLE_TYPE_LABEL,
  diagnose,
  inr,
  saveDiagnosis,
  validateMedia,
  type AiDiagnosis,
  type DiagnosisMedia,
  type DiagnosisMediaKind,
  type DiagnosisVehicleType,
} from "@/lib/ai-diagnoses";
import { formatBytes, toDiagnosisMedia } from "@/lib/ai-diagnoses-media";
import { canonicalBrandsFor, type BrandCategoryId } from "@/lib/brand-list";
import { catalogModelsFor, type BuyCategoryId } from "@/lib/buy-catalog";

/** AI Mechanic vehicle type -> shared brand category / BUY category. */
const AI_VEHICLE_CATEGORY: Record<
  DiagnosisVehicleType,
  { brandCategory: BrandCategoryId; buyCategory: BuyCategoryId }
> = {
  car: { brandCategory: "cars", buyCategory: "cars" },
  bike: { brandCategory: "bikes", buyCategory: "bikes" },
  "three-wheeler": { brandCategory: "three-wheelers", buyCategory: "three-wheelers" },
  truck: { brandCategory: "trucks", buyCategory: "trucks" },
  bus: { brandCategory: "buses", buyCategory: "buses" },
  tractor: { brandCategory: "tractors", buyCategory: "tractors" },
};

const TITLE = "AI Mechanic — Photo, Video & Sound Diagnosis | Motor Wallah";
const DESCRIPTION =
  "Describe the problem, upload a photo, a video or a recording of the engine sound, and the Motor Wallah AI Mechanic suggests the likely fault, the cost range and the workshop skill it needs.";

export const Route = createFileRoute("/ai-mechanic")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Page,
});

const MEDIA_LABEL: Record<DiagnosisMediaKind, string> = {
  photo: "Photo",
  video: "Video",
  audio: "Sound clip",
};

const SKILL_ICON = {
  Mechanical: Wrench,
  Electrical: Sparkles,
  Denting: BadgeCheck,
} as const;

const LEVEL_TEXT: Record<1 | 2 | 3, string> = {
  1: "Level 1 — Basic workshop",
  2: "Level 2 — Skilled workshop",
  3: "Level 3 — Specialist workshop",
};

type Phase = "form" | "analyzing" | "result";

function Page() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [phase, setPhase] = useState<Phase>("form");
  const [vehicleType, setVehicleType] = useState<DiagnosisVehicleType>("car");
  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const [issue, setIssue] = useState("");
  const [media, setMedia] = useState<DiagnosisMedia[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [saved, setSaved] = useState<AiDiagnosis | null>(null);

  const aiCategory = AI_VEHICLE_CATEGORY[vehicleType];
  const aiBrands = canonicalBrandsFor(aiCategory.brandCategory);
  const aiModels = brand ? catalogModelsFor(aiCategory.buyCategory, brand) : [];

  const photoRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  // A pending analysis must not fire after the page is left.
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") recorder.stop();
    };
  }, []);

  const mediaOf = (kind: DiagnosisMediaKind) => media.find((item) => item.kind === kind) ?? null;

  async function attach(kind: DiagnosisMediaKind, file: File | undefined) {
    if (!file) return;
    const problem = validateMedia(kind, file);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const record = await toDiagnosisMedia(kind, file);
      // One file per slot keeps the record small and the result honest.
      setMedia((previous) => [...previous.filter((item) => item.kind !== kind), record]);
    } catch {
      setError("That file could not be read. Please try another one.");
    } finally {
      setBusy(false);
    }
  }

  function removeMedia(kind: DiagnosisMediaKind) {
    setMedia((previous) => previous.filter((item) => item.kind !== kind));
  }

  async function startRecording() {
    setError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("This browser cannot record sound. Upload an audio file instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const type = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type });
        const extension = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const file = new File([blob], `engine-sound-${Date.now()}.${extension}`, { type });
        void attach("audio", file);
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      setError("Microphone access was blocked. Allow the microphone, or upload an audio file.");
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    recorderRef.current = null;
    setRecording(false);
  }

  function startAnalysis() {
    setError(null);
    if (issue.trim().length < 5) {
      setError("Please describe the problem in a few words before you start the diagnosis.");
      return;
    }
    setPhase("analyzing");
    const customer = currentCustomer();
    const result = diagnose({ vehicleType, issue, media });
    timerRef.current = window.setTimeout(() => {
      const record = saveDiagnosis({
        vehicleType,
        brand,
        model,
        issue,
        media,
        result,
        customerName: customer?.name,
        customerMobile: customer?.mobile,
      });
      setSaved(record);
      setPhase("result");
      timerRef.current = null;
    }, 3000);
  }

  function restart() {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setStep(1);
    setPhase("form");
    setVehicleType("car");
    setBrand("");
    setModel("");
    setIssue("");
    setMedia([]);
    setError(null);
    setSaved(null);
  }

  const result = saved?.result ?? null;

  return (
    <div className="mw-ai min-h-screen bg-background">
      <SiteHeader />
      <main className="mw-ai-main">
        <div className="mw-ai-container">
          <header className="mw-ai-head">
            <p className="mw-ai-eyebrow">
              <Stethoscope size={15} /> AI Mechanic
            </p>
            <h1>
              Tell us the problem. <span>We name the fault.</span>
            </h1>
            <p className="mw-ai-lead">
              Add a photo of the damage, a video of the smoke or a recording of the engine sound.
              The AI Mechanic reads it with your description and suggests the likely repair, its
              cost range and the workshop level it needs.
            </p>
          </header>

          {phase === "form" ? (
            <section className="mw-ai-wizard" aria-label="AI Mechanic steps">
              <ol className="mw-ai-steps">
                {[
                  { id: 1, label: "Vehicle" },
                  { id: 2, label: "Photo, video or sound" },
                  { id: 3, label: "Describe the issue" },
                ].map((item) => (
                  <li
                    key={item.id}
                    className={`mw-ai-step${step === item.id ? " is-active" : ""}${
                      step > item.id ? " is-done" : ""
                    }`}
                  >
                    <span className="mw-ai-step-num">{step > item.id ? <CheckCircle2 size={15} /> : item.id}</span>
                    {item.label}
                  </li>
                ))}
              </ol>

              {step === 1 ? (
                <div className="mw-ai-card">
                  <h2>What are we looking at?</h2>
                  <div className="mw-ai-choices" role="radiogroup" aria-label="Vehicle type">
                    {(
                      [
                        { id: "car", label: "Car", hint: "Hatchback, sedan, SUV or taxi", icon: Car },
                        { id: "bike", label: "Bike", hint: "Motorcycle, scooter or moped", icon: Bike },
                        { id: "three-wheeler", label: "3-Wheeler", hint: "Auto rickshaw or cargo auto", icon: CarTaxiFront },
                        { id: "truck", label: "Truck", hint: "Truck, SCV or mini truck", icon: Truck },
                        { id: "bus", label: "Bus", hint: "Bus or school van", icon: Bus },
                        { id: "tractor", label: "Tractor", hint: "Farm tractor or implement", icon: Tractor },
                      ] as const
                    ).map(({ id, label, hint, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={vehicleType === id}
                        className={`mw-ai-choice${vehicleType === id ? " is-on" : ""}`}
                        onClick={() => {
                          setVehicleType(id);
                          setBrand("");
                          setModel("");
                        }}
                        data-testid={`ai-vehicle-${id}`}
                      >
                        <Icon size={20} />
                        <strong>{label}</strong>
                        <small>{hint}</small>
                      </button>
                    ))}
                  </div>

                  <div className="mw-ai-grid">
                    <label className="mw-ai-field">
                      <span>Brand (optional)</span>
                      <select
                        value={brand}
                        onChange={(event) => {
                          setBrand(event.target.value);
                          setModel("");
                        }}
                        data-testid="ai-brand"
                      >
                        <option value="">Select brand</option>
                        {aiBrands.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="mw-ai-field">
                      <span>Model (optional)</span>
                      {aiModels.length > 0 ? (
                        <select
                          value={model}
                          onChange={(event) => setModel(event.target.value)}
                          data-testid="ai-model"
                        >
                          <option value="">Select model</option>
                          {aiModels.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={model}
                          placeholder={brand ? "e.g. Swift VXi" : "Select a brand first"}
                          maxLength={40}
                          onChange={(event) => setModel(event.target.value)}
                          data-testid="ai-model"
                        />
                      )}
                    </label>
                  </div>

                  <div className="mw-ai-foot">
                    <span className="mw-ai-hint">Step 1 of 3</span>
                    <button
                      type="button"
                      className="mw-ai-btn mw-ai-btn-primary"
                      onClick={() => setStep(2)}
                      data-testid="ai-next-1"
                    >
                      Next <ArrowRight size={16} />
                    </button>
                  </div>
                </div>
              ) : null}

              {step === 2 ? (
                <div className="mw-ai-card">
                  <h2>Add a photo, a video or the engine sound</h2>
                  <p className="mw-ai-note">
                    Any one is enough. A photo helps with damage, a video shows smoke or vibration,
                    and a sound clip is best for engine noise. Record sound near the engine, with
                    the vehicle running.
                  </p>

                  <div className="mw-ai-uploads">
                    {/* Photo */}
                    <div className="mw-ai-upload">
                      <div className="mw-ai-upload-head">
                        <Camera size={18} />
                        <strong>Upload Photo</strong>
                        <small>Visual damage · up to {MEDIA_RULES.photo.maxMb} MB</small>
                      </div>
                      {mediaOf("photo") ? (
                        <div className="mw-ai-attached">
                          {mediaOf("photo")!.url ? (
                            <img src={mediaOf("photo")!.url} alt="Damage photo you uploaded" />
                          ) : (
                            <span className="mw-ai-attached-icon">
                              <Camera size={18} />
                            </span>
                          )}
                          <span className="mw-ai-attached-name">{mediaOf("photo")!.name}</span>
                          <button type="button" onClick={() => removeMedia("photo")} aria-label="Remove photo">
                            <Trash2 size={15} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="mw-ai-drop"
                          onClick={() => photoRef.current?.click()}
                          data-testid="ai-upload-photo"
                        >
                          <Upload size={18} /> Choose a photo
                        </button>
                      )}
                      <input
                        ref={photoRef}
                        type="file"
                        accept={MEDIA_RULES.photo.accept}
                        className="mw-ai-file"
                        onChange={(event) => {
                          void attach("photo", event.target.files?.[0]);
                          event.target.value = "";
                        }}
                      />
                    </div>

                    {/* Video */}
                    <div className="mw-ai-upload">
                      <div className="mw-ai-upload-head">
                        <Video size={18} />
                        <strong>Upload Video</strong>
                        <small>Smoke or vibration · up to {MEDIA_RULES.video.maxMb} MB</small>
                      </div>
                      {mediaOf("video") ? (
                        <div className="mw-ai-attached">
                          <span className="mw-ai-attached-icon">
                            <Video size={18} />
                          </span>
                          <span className="mw-ai-attached-name">{mediaOf("video")!.name}</span>
                          <button type="button" onClick={() => removeMedia("video")} aria-label="Remove video">
                            <Trash2 size={15} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="mw-ai-drop"
                          onClick={() => videoRef.current?.click()}
                          data-testid="ai-upload-video"
                        >
                          <Upload size={18} /> Choose a video
                        </button>
                      )}
                      <input
                        ref={videoRef}
                        type="file"
                        accept={MEDIA_RULES.video.accept}
                        className="mw-ai-file"
                        onChange={(event) => {
                          void attach("video", event.target.files?.[0]);
                          event.target.value = "";
                        }}
                      />
                    </div>

                    {/* Audio */}
                    <div className="mw-ai-upload">
                      <div className="mw-ai-upload-head">
                        <Mic size={18} />
                        <strong>Record / Upload Audio</strong>
                        <small>Engine noise · up to {MEDIA_RULES.audio.maxMb} MB</small>
                      </div>
                      <p className="mw-ai-upload-tip">Record sound near the engine.</p>
                      {mediaOf("audio") ? (
                        <div className="mw-ai-attached">
                          <span className="mw-ai-attached-icon">
                            <Mic size={18} />
                          </span>
                          <span className="mw-ai-attached-name">
                            {mediaOf("audio")!.name} · {formatBytes(mediaOf("audio")!.size)}
                          </span>
                          <button type="button" onClick={() => removeMedia("audio")} aria-label="Remove sound clip">
                            <Trash2 size={15} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="mw-ai-rec">
                            <button
                              type="button"
                              className={`mw-ai-btn${recording ? " mw-ai-btn-stop" : ""}`}
                              onClick={recording ? stopRecording : startRecording}
                              data-testid="ai-record-audio"
                            >
                              {recording ? <Square size={14} /> : <Mic size={15} />}
                              {recording ? "Stop recording" : "Record sound"}
                            </button>
                            <button
                              type="button"
                              className="mw-ai-btn mw-ai-btn-ghost"
                              onClick={() => audioRef.current?.click()}
                              data-testid="ai-upload-audio"
                            >
                              <Upload size={15} /> Upload audio
                            </button>
                          </div>
                          <p className="mw-ai-mic-hint" data-testid="ai-mic-hint">
                            If mic is blocked, click the lock icon in your browser URL bar and
                            allow Microphone.
                          </p>
                        </>
                      )}
                      <input
                        ref={audioRef}
                        type="file"
                        accept={MEDIA_RULES.audio.accept}
                        className="mw-ai-file"
                        onChange={(event) => {
                          void attach("audio", event.target.files?.[0]);
                          event.target.value = "";
                        }}
                      />
                    </div>
                  </div>

                  {error ? (
                    <p className="mw-ai-error" role="alert">
                      {error}
                    </p>
                  ) : null}

                  <div className="mw-ai-foot">
                    <button type="button" className="mw-ai-btn mw-ai-btn-ghost" onClick={() => setStep(1)}>
                      <ArrowLeft size={16} /> Back
                    </button>
                    <button
                      type="button"
                      className="mw-ai-btn mw-ai-btn-primary"
                      onClick={() => setStep(3)}
                      disabled={busy}
                      data-testid="ai-next-2"
                    >
                      Next <ArrowRight size={16} />
                    </button>
                  </div>
                </div>
              ) : null}

              {step === 3 ? (
                <div className="mw-ai-card">
                  <h2>Describe the issue</h2>
                  <label className="mw-ai-field">
                    <span>What does the vehicle do?</span>
                    <textarea
                      rows={5}
                      maxLength={600}
                      value={issue}
                      placeholder="e.g. A hard clunk from the front when I brake, and the pedal feels soft."
                      onChange={(event) => {
                        setIssue(event.target.value);
                        if (error) setError(null);
                      }}
                      data-testid="ai-issue"
                    />
                  </label>
                  <p className="mw-ai-note">
                    {VEHICLE_TYPE_LABEL[vehicleType]}
                    {brand.trim() ? ` · ${brand.trim()}` : ""}
                    {model.trim() ? ` ${model.trim()}` : ""} ·{" "}
                    {media.length > 0
                      ? `${media.length} file${media.length > 1 ? "s" : ""} attached`
                      : "no file attached"}
                  </p>

                  {error ? (
                    <p className="mw-ai-error" role="alert">
                      {error}
                    </p>
                  ) : null}

                  <div className="mw-ai-foot">
                    <button type="button" className="mw-ai-btn mw-ai-btn-ghost" onClick={() => setStep(2)}>
                      <ArrowLeft size={16} /> Back
                    </button>
                    <button
                      type="button"
                      className="mw-ai-btn mw-ai-btn-primary mw-ai-btn-cta"
                      onClick={startAnalysis}
                      data-testid="ai-diagnose"
                    >
                      <Stethoscope size={16} /> Diagnose Now
                    </button>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {phase === "analyzing" ? (
            <section className="mw-ai-card mw-ai-analyzing" aria-live="polite" aria-busy="true">
              <Loader2 className="mw-ai-spinner" size={34} />
              <h2>AI Mechanic is analyzing...</h2>
              <p className="mw-ai-note">
                Reading your description and the attached media to name the likely fault.
              </p>
              <div className="mw-ai-scan" aria-hidden="true">
                <span />
              </div>
            </section>
          ) : null}

          {phase === "result" && result && saved ? (
            <section className="mw-ai-result" data-testid="ai-result">
              <div className="mw-ai-result-head">
                <p className="mw-ai-eyebrow">
                  <Stethoscope size={15} /> AI diagnosis ready
                </p>
                <h2>
                  Detected Issue: <span>{result.issue}</span>
                </h2>
                <p className="mw-ai-note">{result.summary}</p>
              </div>

              <div className="mw-ai-result-grid">
                <div className="mw-ai-result-item">
                  <small>Estimated Cost</small>
                  <strong data-testid="ai-cost">
                    {inr(result.costLow)} to {inr(result.costHigh)}
                  </strong>
                  <span>Parts and labour · final estimate after inspection</span>
                </div>
                <div className="mw-ai-result-item">
                  <small>Required Workshop Level</small>
                  <strong data-testid="ai-level">Level {result.workshopLevel}</strong>
                  <span>{LEVEL_TEXT[result.workshopLevel]}</span>
                </div>
                <div className="mw-ai-result-item">
                  <small>Required Skill</small>
                  <strong data-testid="ai-skill">
                    {(() => {
                      const Icon = SKILL_ICON[result.skill];
                      return <Icon size={16} />;
                    })()}
                    {result.skill}
                  </strong>
                  <span>Matched to the workshop department</span>
                </div>
              </div>

              <div className="mw-ai-result-meta">
                <span>
                  {VEHICLE_TYPE_LABEL[saved.vehicleType] ?? saved.vehicleType}
                  {saved.brand ? ` · ${saved.brand}` : ""}
                  {saved.model ? ` ${saved.model}` : ""}
                </span>
                <span>Reference {saved.id}</span>
              </div>

              <div className="mw-ai-result-actions">
                <Link
                  to="/services"
                  search={{ view: "form", cat: result.category, dept: result.department, diagnosis: saved.id }}
                  className="mw-ai-btn mw-ai-btn-primary mw-ai-btn-cta"
                  data-testid="ai-book-workshop"
                >
                  <Wrench size={16} /> Book a Workshop for this Issue
                </Link>
                <button type="button" className="mw-ai-btn mw-ai-btn-ghost" onClick={restart}>
                  <RotateCcw size={15} /> Diagnose another vehicle
                </button>
              </div>

              <p className="mw-ai-disclaimer">
                This is an automated estimate from your description and media. A workshop confirms
                the fault and the final price after inspection. The request is saved for the Motor
                Wallah team under reference {saved.id}.
              </p>
            </section>
          ) : null}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
