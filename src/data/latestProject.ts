// The hero's one next action: a preview of the most recent project that
// links to its page. The summary states the finding, not what the project
// is; the Selected work card already says that.
export const latestProject: {
  title: string;
  summary: string;
  href: string;
  /** Preview image under public/, e.g. "/work/<slug>/preview.webp"; null shows a blank frame */
  image: string | null;
} = {
  title: "Which lap should an F1 car pit on?",
  summary: "A rule of thumb beat the best forecaster at timing pit stops.",
  href: "/work/race-strategy",
  // A crop of the race replay's track map (Jeddah 2025, lap 15)
  image: "/work/race-strategy/preview.webp",
};
