/** Studio screen configuration: dialogs, save states, zoom limits, build stamp. */
import { msg } from "@/lib/msg";
/** Build stamp (date and commit) injected at build time; "dev" in tests. */
export const BUILD = typeof __BUILD_INFO__ !== "undefined" ? __BUILD_INFO__ : { commit: "dev", date: "" };

export type DialogId = "" | "slab" | "photo" | "shape" | "edges" | "openings" | "quote" | "scan" | "projects" | "export" | "checks" | "help" | "defects" | "settings" | "share" | "dxf" | "stock" | "new";
export const dialogCopy: Record<Exclude<DialogId, "">, { title: string; description: string }> = {
  slab: { title: msg("Slab settings"), description: msg("Use the actual measurements of the photographed slab.") },
  photo: { title: msg("Adjust slab photo"), description: msg("Straighten, correct perspective and frame the slab edges.") },
  shape: { title: msg("Piece shape"), description: msg("Rectangle with shaped corners, circle, arch, curved band or free form.") },
  scan: { title: msg("Scan shapes"), description: msg("Trace pieces from a photo of templates or a drawing.") },
  edges: { title: msg("Edge cuts"), description: msg("Straight or 45° mitre on each side, below or above.") },
  openings: { title: msg("Openings"), description: msg("Sinks, tap holes, hobs and other cut-outs, positioned from the edges.") },
  quote: { title: msg("Quote"), description: msg("Prices per m², per metre of edge and per cut-out; totals update as you type.") },
  projects: { title: msg("Your projects"), description: msg("Saved projects are available when you return.") },
  new: { title: msg("New project"), description: msg("Give the project a name. You add the slabs and the pieces next.") },
  export: { title: msg("Export project"), description: msg("Keep a project file or share the planned layout.") },
  checks: { title: msg("Placement checks"), description: msg("Rectangular placement checks for the current project.") },
  help: { title: msg("From slab to finished surface"), description: msg("Plan the pattern before you make the cut.") },
  defects: { title: msg("Marked defects"), description: msg("Mark damaged areas so placement checks keep pieces clear of them.") },
  stock: { title: msg("Slab from stock"), description: msg("Take a slab or remnant from your stock, with its photo and size. It is marked reserved for this project.") },
  dxf: { title: msg("Import DXF"), description: msg("Pieces and openings from an architect's plan, a digital template or a CAD drawing.") },
  share: { title: msg("Customer approval link"), description: msg("Send your customer a link: they see the project in 3D on your slab photos and approve it or ask for changes.") },
  settings: { title: msg("Settings"), description: msg("Cutting rules for this project, and how the studio works on this computer.") },
};
export type SaveState = "new" | "dirty" | "saved";
export const saveLabels: Record<SaveState, string> = {
  new: msg("Not saved yet"),
  dirty: msg("Unsaved changes"),
  saved: msg("All changes saved"),
};
export type ProjectSummary = { id: string; name: string; updated: string };
export type DragState = {
  id: string;
  assembly: boolean;
  start: { x: number; y: number };
  x: number;
  y: number;
  recorded: boolean;
  /** Assembly drawing area, held still while a piece is dragged. */
  box?: string;
};
export const ZOOM_MIN = 0.25,
  ZOOM_MAX = 3,
  ZOOM_STEP = 0.25;

