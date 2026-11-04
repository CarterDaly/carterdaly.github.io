// The hero's one next action: a preview of the most recent project that
// links to its page. Placeholder until that project is added; replace these
// fields (and point href at its page) before publishing.
export const latestProject: {
  title: string;
  summary: string;
  href: string;
  /** Preview image under public/, e.g. "/work/<slug>/preview.jpg"; null shows a blank frame */
  image: string | null;
} = {
  title: "Project title",
  summary: "One line on what it does and what it found.",
  href: "#",
  image: null,
};
