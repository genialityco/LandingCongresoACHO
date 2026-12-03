import { Fragment, type CSSProperties } from "react";
import type { Device, MediaRef } from "@/lib/model/types";
import { Icon } from "../icons";
import { anchorDecls, cssValue, MEDIA, responsiveCss, rule } from "../styles/css";
import type { Background } from "../styles/types";
import { CarouselClient } from "./client/Carousel";
import { AgendaClient } from "./client/Agenda";
import { CountdownClient } from "./client/Countdown";
import { FormClient, type FormFieldDef } from "./client/Form";
import { GalleryClient } from "./client/Gallery";
import { RegistrationForm, type RegistrationTexts } from "./client/Registration";
import { Dismissible } from "./client/Misc";
import {
  BackgroundLayer,
  backgroundCss,
  getBlockStyle,
  Img,
  isEditing,
  linkProps,
  rootRef,
  StyleTag,
  type BlockProps,
  type InlineText,
  type SlotRender,
} from "./shared";

const JUSTIFY = { start: "flex-start", center: "center", end: "flex-end" } as const;

// ---------- Hero ----------
export type ContentPosition = {
  h?: "start" | "center" | "end";
  v?: "start" | "center" | "end";
  maxWidth?: string;
  textAlign?: "left" | "center" | "right";
  gap?: string;
};

export type HeroProps = BlockProps<{
  content: SlotRender;
  background: Background;
  contentPosition: Partial<Record<Device, ContentPosition>>;
  ariaLabel?: string;
}>;

export function HeroBlock(p: HeroProps) {
  const s = getBlockStyle(p);
  const Content = p.content;
  let css = s.css + backgroundCss(s.selector, p.background);
  css += responsiveCss(`${s.selector} > .lp-hero-inner`, p.contentPosition, (c) => ({
    "justify-content": c.h ? JUSTIFY[c.h] : undefined,
    "align-items": c.v ? JUSTIFY[c.v] : undefined,
  }));
  css += responsiveCss(`${s.selector} .lp-hero-content`, p.contentPosition, (c) => ({
    "max-width": c.maxWidth,
    "text-align": c.textAlign,
    "align-items": c.textAlign === "center" ? "center" : c.textAlign === "right" ? "flex-end" : c.textAlign === "left" ? "flex-start" : undefined,
    gap: c.gap,
  }));
  return (
    <section ref={rootRef(p)} className={`lp-hero ${s.className}`} aria-label={p.ariaLabel || undefined} {...s.attrs}>
      <StyleTag css={css} />
      <BackgroundLayer bg={p.background} isEditing={isEditing(p)} />
      <div className="lp-hero-inner">
        <Content className="lp-hero-content" minEmptyHeight={120} />
      </div>
    </section>
  );
}

// ---------- Superposición libre ----------
export type OverlayContainerProps = BlockProps<{
  layers: SlotRender;
  background: Background;
  mobileStack: boolean;
  mobileGap: string;
}>;

export function OverlayContainerBlock(p: OverlayContainerProps) {
  const s = getBlockStyle(p);
  const Layers = p.layers;
  let css = s.css + backgroundCss(s.selector, p.background);
  // En mobile, apilar las capas en flujo normal evita solapamientos ilegibles.
  if (p.mobileStack !== false) {
    const gap = cssValue(p.mobileGap) ?? "16px";
    css += `${MEDIA.mobile}{${s.selector} .lp-overlay-layers{display:flex;flex-direction:column;gap:${gap};padding:24px var(--lp-gutter)}${s.selector} .lp-overlay-layers > .lp-overlay-layer{position:relative;left:auto;right:auto;top:auto;bottom:auto;translate:none;max-width:100%}}`;
  }
  return (
    <div ref={rootRef(p)} className={`lp-overlay-container ${s.className}`} {...s.attrs}>
      <StyleTag css={css} />
      <BackgroundLayer bg={p.background} isEditing={isEditing(p)} />
      <Layers className="lp-overlay-layers" allow={["OverlayLayer"]} minEmptyHeight={200} />
    </div>
  );
}

export type OverlayLayerProps = BlockProps<{ content: SlotRender }>;

export function OverlayLayerBlock(p: OverlayLayerProps) {
  const s = getBlockStyle(p, { omit: ["offsetX", "offsetY", "anchor"] });
  const Content = p.content;
  // Ancla + desplazamiento relativos al contenedor, por dispositivo (herencia desktop → tablet → mobile).
  let last: { anchor?: string; x?: string; y?: string } = {};
  const resolved: Partial<Record<Device, { anchor: string; x?: string; y?: string }>> = {};
  for (const d of ["desktop", "tablet", "mobile"] as Device[]) {
    const b = p.layout?.[d];
    if (b && (b.anchor || b.offsetX !== undefined || b.offsetY !== undefined)) {
      last = { anchor: b.anchor ?? last.anchor, x: b.offsetX ?? last.x, y: b.offsetY ?? last.y };
      resolved[d] = { anchor: last.anchor ?? "center", x: last.x, y: last.y };
    }
  }
  if (!resolved.desktop) resolved.desktop = { anchor: "center" };
  const css = s.css + responsiveCss(s.selector, resolved, (r) => anchorDecls(r.anchor as never, r.x, r.y));
  return (
    <div ref={rootRef(p)} className={`lp-overlay-layer ${s.className}`} {...s.attrs}>
      <StyleTag css={css} />
      <Content className="lp-flow lp-flow-layer" minEmptyHeight={60} />
    </div>
  );
}

// ---------- CTA ----------
export type CtaButton = { label: string; href: string; variant: "primary" | "secondary" | "outline" };

export type CtaProps = BlockProps<{
  background: Background;
  eyebrow: string;
  title: InlineText;
  text: InlineText;
  buttons: CtaButton[];
  align: "left" | "center";
}>;

export function CtaBlock(p: CtaProps) {
  const s = getBlockStyle(p);
  const center = p.align === "center";
  const css = s.css + backgroundCss(s.selector, p.background);
  return (
    <section ref={rootRef(p)} className={`lp-cta ${s.className}`} style={{ justifyContent: center ? "center" : "flex-start" }} {...s.attrs}>
      <StyleTag css={css} />
      <BackgroundLayer bg={p.background} isEditing={isEditing(p)} />
      <div className="lp-cta-inner" style={{ textAlign: center ? "center" : "left", alignItems: center ? "center" : "flex-start" }}>
        {p.eyebrow ? <p className="lp-subtitle" style={{ color: "inherit", opacity: 0.85 }}>{p.eyebrow}</p> : null}
        <h2>{p.title}</h2>
        {p.text ? <p style={{ opacity: 0.9 }}>{p.text}</p> : null}
        {p.buttons?.length ? (
          <div className="lp-cta-actions" style={{ justifyContent: center ? "center" : "flex-start" }}>
            {p.buttons.map((b, i) => (
              <a key={i} className={`lp-btn lp-btn-${b.variant ?? "primary"}`} {...linkProps(b.href)}>
                {b.label}
              </a>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

// ---------- Carrusel ----------
export type CarouselProps = BlockProps<{
  slides: { image: MediaRef | null; title: string; text: string; buttonLabel: string; buttonHref: string }[];
  autoplay: boolean;
  interval: number;
  showArrows: boolean;
  showDots: boolean;
  ariaLabel: string;
}>;

export function CarouselBlock(p: CarouselProps) {
  const s = getBlockStyle(p);
  const slides = (p.slides ?? []).map((sl, i) => (
    <Fragment key={i}>
      <Img media={sl.image} alt={sl.image?.alt ?? sl.title ?? ""} eager={i === 0} />
      {sl.title || sl.text || sl.buttonLabel ? (
        <div className="lp-carousel-caption">
          {sl.title ? <h3 style={{ color: "#fff" }}>{sl.title}</h3> : null}
          {sl.text ? <p>{sl.text}</p> : null}
          {sl.buttonLabel ? (
            <a className="lp-btn lp-btn-primary" {...linkProps(sl.buttonHref)}>
              {sl.buttonLabel}
            </a>
          ) : null}
        </div>
      ) : null}
    </Fragment>
  ));
  return (
    <div ref={rootRef(p)} className={`lp-carousel ${s.className}`} {...s.attrs}>
      <StyleTag css={s.css} />
      <CarouselClient
        slides={slides}
        autoplay={p.autoplay}
        interval={p.interval}
        showArrows={p.showArrows}
        showDots={p.showDots}
        editing={isEditing(p)}
        label={p.ariaLabel || "Carrusel"}
      />
    </div>
  );
}

// ---------- Galería ----------
export type GalleryProps = BlockProps<{
  images: { image: MediaRef | null; caption: string }[];
  aspect: "1/1" | "4/3" | "16/9" | "3/4";
  lightbox: boolean;
}>;

export function GalleryBlock(p: GalleryProps) {
  const s = getBlockStyle(p, { container: "grid" });
  const images = (p.images ?? [])
    .filter((i) => i.image?.url)
    .map((i) => ({ url: i.image!.url, thumbUrl: i.image!.thumbUrl, alt: i.image!.alt ?? i.caption ?? "", caption: i.caption }));
  return (
    <div ref={rootRef(p)} className={`lp-gallery ${s.className}`} {...s.attrs}>
      <StyleTag css={s.css} />
      <GalleryClient images={images} aspect={(p.aspect ?? "4/3").replace("/", " / ")} lightbox={p.lightbox !== false} editing={isEditing(p)} />
    </div>
  );
}

// ---------- Tarjetas / testimonios / estadísticas ----------
/** Estilo individual de un texto (vacío = tema). */
export type TextStyle = { color?: string; size?: string; align?: "left" | "center" | "right"; uppercase?: boolean };

function textStyleCss(t?: TextStyle): CSSProperties | undefined {
  if (!t) return undefined;
  const style: CSSProperties = {
    color: cssValue(t.color),
    fontSize: cssValue(t.size),
    textAlign: t.align,
    textTransform: t.uppercase ? "uppercase" : undefined,
  };
  return Object.values(style).some((v) => v !== undefined) ? style : undefined;
}

export type CardsProps = BlockProps<{
  items: { image: MediaRef | null; icon: string; iconImage?: MediaRef | null; title: string; text: string; linkLabel: string; href: string; background?: string; titleStyle?: TextStyle; textStyle?: TextStyle }[];
  /** Sin fondo, borde, sombra ni elevación al pasar el cursor. */
  transparent?: boolean;
  /** Desenfoca el fondo detrás de la tarjeta (efecto vidrio). */
  glass?: boolean;
  /** Alineación del contenido de la tarjeta (icono, textos y botón). */
  contentAlign?: "left" | "center" | "right";
  /** El enlace se muestra como texto o como botón. */
  linkStyle?: "link" | "button";
  /** Colores de las tarjetas (vacío = tema). */
  colors?: { background?: string; border?: string; title?: string; text?: string; link?: string; iconBackground?: string; iconColor?: string; buttonBackground?: string; buttonText?: string };
  /** Heredado: antes solo se podía elegir una opción. */
  media?: "image" | "icon" | "none";
  /** Qué elementos visuales mostrar; se pueden combinar. */
  show?: ("image" | "icon")[];
  /** Tamaño del icono en px (catálogo o PNG personalizado). */
  iconSize?: number;
  /** Recuadro de color detrás del icono. */
  iconBackground?: boolean;
}>;

export function CardsBlock(p: CardsProps) {
  const base = getBlockStyle(p, { container: "grid" });
  const c0 = p.colors ?? {};
  const s = {
    ...base,
    css:
      base.css +
      rule(`${base.selector} .lp-card`, { background: c0.background, "border-color": c0.border }) +
      rule(`${base.selector} .lp-card h3`, { color: c0.title }) +
      rule(`${base.selector} .lp-card-text`, { color: c0.text }) +
      rule(`${base.selector} .lp-card-link`, { color: c0.link }) +
      rule(`${base.selector} .lp-card-button`, {
        "--b-bg": c0.buttonBackground || "var(--lp-btn-primary-bg)",
        "--b-color": c0.buttonText || "var(--lp-btn-primary-color)",
        "--b-border": c0.buttonBackground || "var(--lp-btn-primary-border)",
      }) +
      (p.glass ? rule(`${base.selector} .lp-card`, { "backdrop-filter": "blur(10px)", "-webkit-backdrop-filter": "blur(10px)" }) : "") +
      (p.contentAlign
        ? rule(`${base.selector} .lp-card-body`, {
            "text-align": p.contentAlign,
            "align-items": p.contentAlign === "center" ? "center" : p.contentAlign === "right" ? "flex-end" : "flex-start",
          })
        : "") +
      rule(`${base.selector} .lp-card-icon`, { background: c0.iconBackground, color: c0.iconColor }) +
      (p.transparent
        ? rule(`${base.selector} .lp-card`, { background: "transparent", border: "0", "box-shadow": "none", transform: "none" }) +
          rule(`${base.selector} .lp-card-body`, { "padding-left": "0", "padding-right": "0" })
        : ""),
  };
  return (
    <div ref={rootRef(p)} className={`lp-cards ${s.className}`} {...s.attrs}>
      <StyleTag css={s.css} />
      {(p.items ?? []).map((c, i) => {
        const show = p.show ?? (p.media === "image" ? ["image"] : p.media === "icon" || p.media === undefined ? ["icon"] : []);
        // Cada elemento solo se dibuja si tiene contenido: lo vacío no deja espacio.
        const showImage = show.includes("image") && !!c.image?.url;
        const customIcon = c.iconImage?.url ? c.iconImage : null;
        const showIcon = show.includes("icon") && (!!customIcon || !!c.icon);
        const iconSize = Math.max(16, Math.min(160, Number(p.iconSize) || 24));
        const iconBox = p.iconBackground === false ? { background: "transparent", width: "auto", height: "auto", borderRadius: 0 } : { width: Math.round(iconSize * 2), height: Math.round(iconSize * 2) };
        // Sin icono, título, texto ni enlace no se dibuja el cuerpo: la tarjeta es solo la imagen.
        const hasBody = showIcon || !!c.title || !!c.text || !!c.linkLabel;
        return (
          <article key={i} className={`lp-card${hasBody ? "" : " lp-card-image-only"}`} style={c.background ? { background: cssValue(c.background) } : undefined}>
            {showImage ? <Img media={c.image} alt={c.image?.alt ?? c.title ?? ""} className="lp-card-media" /> : null}
            {hasBody ? (
              <div className="lp-card-body">
                {showIcon ? (
                  <span className="lp-card-icon" style={iconBox}>
                    {customIcon ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={customIcon.url} alt={customIcon.alt ?? ""} width={iconSize} height={iconSize} loading="lazy" style={{ width: iconSize, height: iconSize, objectFit: "contain" }} />
                    ) : (
                      <Icon name={c.icon} size={iconSize} />
                    )}
                  </span>
                ) : null}
                {c.title ? <h3 style={textStyleCss(c.titleStyle)}>{c.title}</h3> : null}
                {c.text ? <p className="lp-card-text" style={textStyleCss(c.textStyle)}>{c.text}</p> : null}
                {c.linkLabel ? (
                  p.linkStyle === "button" ? (
                    <a className="lp-btn lp-btn-custom lp-card-button" {...linkProps(c.href)}>
                      {c.linkLabel}
                    </a>
                  ) : (
                    <a className="lp-card-link" {...linkProps(c.href)}>
                      {c.linkLabel} →
                    </a>
                  )
                ) : null}
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

export type TestimonialsProps = BlockProps<{
  items: { quote: string; name: string; role: string; avatar: MediaRef | null; rating: number }[];
}>;

export function TestimonialsBlock(p: TestimonialsProps) {
  const s = getBlockStyle(p, { container: "grid" });
  return (
    <div ref={rootRef(p)} className={`lp-testimonials ${s.className}`} {...s.attrs}>
      <StyleTag css={s.css} />
      {(p.items ?? []).map((t, i) => (
        <figure key={i} className="lp-testimonial" style={{ margin: 0 }}>
          {t.rating ? (
            <div aria-label={`${t.rating} de 5 estrellas`} style={{ color: "#f59e0b", display: "flex", gap: 2 }}>
              {Array.from({ length: Math.min(5, t.rating) }, (_, k) => (
                <Icon key={k} name="star" size={16} />
              ))}
            </div>
          ) : null}
          <blockquote>“{t.quote}”</blockquote>
          <figcaption>
            {t.avatar?.url ? <Img media={t.avatar} alt={t.name} thumb /> : null}
            <div>
              <strong>{t.name}</strong>
              {t.role ? <small>{t.role}</small> : null}
            </div>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

export type StatsProps = BlockProps<{ items: { value: string; label: string }[] }>;

export function StatsBlock(p: StatsProps) {
  const s = getBlockStyle(p, { container: "grid" });
  return (
    <div ref={rootRef(p)} className={`lp-stats ${s.className}`} {...s.attrs}>
      <StyleTag css={s.css} />
      {(p.items ?? []).map((st, i) => (
        <div key={i} className="lp-stat">
          <div className="lp-stat-value">{st.value}</div>
          <div className="lp-stat-label">{st.label}</div>
        </div>
      ))}
    </div>
  );
}

// ---------- Formulario / FAQ / banner ----------
export type FormProps = BlockProps<{
  formId: string;
  fields: FormFieldDef[];
  submitLabel: string;
  successMessage: string;
  buttonVariant: "primary" | "secondary" | "outline";
}>;

export function FormBlock(p: FormProps) {
  const s = getBlockStyle(p);
  return (
    <div ref={rootRef(p)} className={s.className} style={{ width: "100%" }} {...s.attrs}>
      <StyleTag css={s.css} />
      <FormClient
        formId={p.formId || p.id}
        fields={p.fields ?? []}
        submitLabel={p.submitLabel || "Enviar"}
        successMessage={p.successMessage || "¡Gracias!"}
        buttonClass={`lp-btn lp-btn-${p.buttonVariant ?? "primary"}`}
        editing={isEditing(p)}
      />
    </div>
  );
}

// ---------- Inscripción al evento (imagen + formulario con control de duplicados) ----------
export type RegistrationProps = BlockProps<
  RegistrationTexts & {
    image: MediaRef | null;
    imageAlt: string;
    title: InlineText;
    text: InlineText;
    colors?: { card?: string; title?: string; text?: string; label?: string; input?: string; button?: string; buttonText?: string };
  }
>;

export function RegistrationBlock(p: RegistrationProps) {
  const s = getBlockStyle(p);
  const c = p.colors ?? {};
  const css =
    s.css +
    rule(s.selector, {
      "--lp-reg-card": c.card,
      "--lp-reg-title": c.title,
      "--lp-reg-text": c.text,
      "--lp-reg-label": c.label,
      "--lp-reg-input": c.input,
      "--lp-reg-btn": c.button,
      "--lp-reg-btn-text": c.buttonText,
    });
  return (
    <div ref={rootRef(p)} className={`lp-registration ${s.className}`} {...s.attrs}>
      <StyleTag css={css} />
      <div className="lp-registration-media">
        {/* Relleno difuminado: la imagen se ve completa aunque el formulario sea más alto. */}
        {p.image?.url ? <Img media={p.image} alt="" className="lp-registration-media-fill" /> : null}
        <Img media={p.image} alt={p.imageAlt} />
      </div>
      <div className="lp-registration-body">
        {p.title ? <h2 className="lp-registration-title">{p.title}</h2> : null}
        {p.text ? <p className="lp-registration-text">{p.text}</p> : null}
        <RegistrationForm texts={p} editing={isEditing(p)} />
      </div>
    </div>
  );
}

export type FaqProps = BlockProps<{ items: { question: string; answer: string }[]; openFirst: boolean }>;

export function FaqBlock(p: FaqProps) {
  const s = getBlockStyle(p);
  return (
    <div ref={rootRef(p)} className={`lp-faq ${s.className}`} {...s.attrs}>
      <StyleTag css={s.css} />
      {(p.items ?? []).map((q, i) => (
        <details key={i} open={p.openFirst && i === 0 ? true : undefined}>
          <summary>{q.question}</summary>
          <div style={{ whiteSpace: "pre-line" }}>{q.answer}</div>
        </details>
      ))}
    </div>
  );
}

export type PromoBannerProps = BlockProps<{
  badge: string;
  text: InlineText;
  linkLabel: string;
  href: string;
  background: string;
  textColor: string;
  dismissible: boolean;
}>;

export function PromoBannerBlock(p: PromoBannerProps) {
  const s = getBlockStyle(p);
  const css = s.css + rule(s.selector, { background: p.background, color: p.textColor });
  const body = (
    <>
      <StyleTag css={css} />
      {p.badge ? <span className="lp-promo-badge">{p.badge}</span> : null}
      <span>{p.text}</span>
      {p.linkLabel ? (
        <a {...linkProps(p.href)} style={{ fontWeight: 700, textDecoration: "underline" }}>
          {p.linkLabel}
        </a>
      ) : null}
    </>
  );
  if (p.dismissible) {
    return (
      <div ref={rootRef(p)} style={{ width: "100%" }} {...s.attrs}>
        <Dismissible className={`lp-promo ${s.className}`} editing={isEditing(p)}>
          {body}
        </Dismissible>
      </div>
    );
  }
  return (
    <div ref={rootRef(p)} className={`lp-promo ${s.className}`} role="region" aria-label="Promoción" {...s.attrs}>
      {body}
    </div>
  );
}

// ---------- Contador ----------
export type CountdownProps = BlockProps<{
  /** Fecha objetivo en ISO (UTC). */
  target: string;
  size: "small" | "medium" | "large";
  variant: "boxes" | "plain";
  showDays: boolean;
  showSeconds: boolean;
  labels: { days: string; hours: string; minutes: string; seconds: string };
  finishedText: string;
  numberColor: string;
  labelColor: string;
  boxColor: string;
  /** Color de número por unidad (vacío = numberColor). */
  unitColors?: { days?: string; hours?: string; minutes?: string; seconds?: string };
  boxBorderColor?: string;
  /** Desenfoca el fondo detrás de los recuadros. */
  glass?: boolean;
  /** Los recuadros se reparten todo el ancho disponible. */
  stretch?: boolean;
}>;

export function CountdownBlock(p: CountdownProps) {
  const s = getBlockStyle(p);
  const css =
    s.css +
    rule(s.selector, {
      "--lp-cd-number": p.numberColor,
      "--lp-cd-label": p.labelColor,
      "--lp-cd-box": p.boxColor,
      "--lp-cd-border": p.boxBorderColor,
    }) +
    (["days", "hours", "minutes", "seconds"] as const)
      .map((u) => rule(`${s.selector} .lp-countdown-unit[data-unit="${u}"] .lp-countdown-value`, { color: p.unitColors?.[u] }))
      .join("");
  return (
    <div ref={rootRef(p)} className={`lp-countdown is-${p.size ?? "medium"} is-${p.variant ?? "boxes"}${p.glass ? " is-glass" : ""}${p.stretch ? " is-stretch" : ""} ${s.className}`} {...s.attrs}>
      <StyleTag css={css} />
      <CountdownClient
        targetIso={p.target ?? ""}
        labels={{ days: p.labels?.days || "Días", hours: p.labels?.hours || "Horas", minutes: p.labels?.minutes || "Minutos", seconds: p.labels?.seconds || "Segundos" }}
        showDays={p.showDays !== false}
        showSeconds={p.showSeconds !== false}
        finishedText={p.finishedText ?? ""}
      />
    </div>
  );
}

// ---------- Agenda del evento (datos en vivo del backend de GEN) ----------
export type AgendaProps = BlockProps<{
  /** Id del evento en GEN (vacío = el del congreso). */
  eventId: string;
  showRoomFilter: boolean;
  note: string;
  emptyText: string;
  colors?: { active?: string; activeText?: string; card?: string; time?: string; live?: string };
}>;

export function AgendaBlock(p: AgendaProps) {
  const s = getBlockStyle(p);
  const c = p.colors ?? {};
  const css =
    s.css +
    rule(s.selector, {
      "--lp-agenda-active": c.active,
      "--lp-agenda-active-text": c.activeText,
      "--lp-agenda-card": c.card,
      "--lp-agenda-time": c.time,
      "--lp-agenda-live": c.live,
    });
  return (
    <div ref={rootRef(p)} className={`lp-agenda ${s.className}`} {...s.attrs}>
      <StyleTag css={css} />
      <AgendaClient eventId={(p.eventId ?? "").trim()} showRoomFilter={p.showRoomFilter !== false} note={p.note ?? ""} emptyText={p.emptyText ?? ""} />
    </div>
  );
}
