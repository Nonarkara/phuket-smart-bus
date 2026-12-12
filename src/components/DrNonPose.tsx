import "./drNonPose.css";

/** The adjacent copy gives the gesture its meaning. The four poses share the supplied image. */
export function DrNonPose({ pose }: { pose: "open-hand" | "thinking" }) {
  return <span aria-hidden="true" className={`dr-non-pose dr-non-pose--${pose}`} />;
}
