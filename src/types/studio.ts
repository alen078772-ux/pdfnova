export type StudioSectionId =
  | "documents"
  | "crop"
  | "enhance"
  | "export"
  | "print"
  | "photo"
  | "id-card"
  | "help";

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export type QuadCorners = readonly [Point2D, Point2D, Point2D, Point2D];

export type EnhancePreset =
  | "none"
  | "auto"
  | "grayscale"
  | "bw"
  | "scan"
  | "bg-clean";

export interface EnhanceSettings {
  readonly brightness: number; // -100..100
  readonly contrast: number; // -100..100
  readonly sharpness: number; // 0..100
  readonly saturation: number; // -100..100
  readonly preset: EnhancePreset;
}

export const DEFAULT_ENHANCE_SETTINGS: EnhanceSettings = {
  brightness: 0,
  contrast: 0,
  sharpness: 0,
  saturation: 0,
  preset: "none",
};

export const DEFAULT_CROP_CORNERS: QuadCorners = [
  { x: 0.04, y: 0.04 },
  { x: 0.96, y: 0.04 },
  { x: 0.96, y: 0.96 },
  { x: 0.04, y: 0.96 },
];

export interface StudioPageItem {
  readonly id: string;
  readonly name: string;
  readonly originalBlob: Blob;
  readonly currentBlob: Blob;
  readonly width: number;
  readonly height: number;
  readonly rotation: 0 | 90 | 180 | 270;
  readonly corners: QuadCorners;
  readonly enhance: EnhanceSettings;
  readonly history: readonly Blob[];
  readonly historyIndex: number;
}

export type PaperPresetId = "a4" | "a3" | "a5" | "letter" | "legal" | "custom";

export type AlignX = "left" | "center" | "right";
export type AlignY = "top" | "center" | "bottom";

export interface ExportSettings {
  readonly paperPreset: PaperPresetId;
  readonly customWidthMm: number;
  readonly customHeightMm: number;
  readonly orientation: "portrait" | "landscape";
  readonly marginMm: number;
  readonly imagesPerSheet: 1 | 2 | 4;
  readonly scaleMode: "fit" | "fill" | "custom";
  readonly customScale: number; // 0.2..1.5
  readonly alignX: AlignX;
  readonly alignY: AlignY;
}

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  paperPreset: "a4",
  customWidthMm: 210,
  customHeightMm: 297,
  orientation: "portrait",
  marginMm: 10,
  imagesPerSheet: 1,
  scaleMode: "fit",
  customScale: 1,
  alignX: "center",
  alignY: "center",
};

export interface DuplexSettings {
  readonly enabled: boolean;
  readonly frontPageId: string | null;
  readonly backBlob: Blob | null;
  readonly backName: string | null;
  readonly backScale: number; // 0.3..1.5
  readonly backRotation: 0 | 90 | 180 | 270;
  readonly alignX: AlignX;
  readonly alignY: AlignY;
}

export const DEFAULT_DUPLEX_SETTINGS: DuplexSettings = {
  enabled: false,
  frontPageId: null,
  backBlob: null,
  backName: null,
  backScale: 1,
  backRotation: 0,
  alignX: "center",
  alignY: "center",
};

export type IdCardTemplateId = "aadhaar" | "pan" | "voter-id" | "generic";
export type IdCardLayoutMode = "front-back-a4" | "pvc-size" | "a4-printable";
