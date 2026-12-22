-- The picture of an asset that is none itself (information-architecture.md, Library): a 3D model as its viewer first
-- drew it, kept once and shown to the whole team in place of the picture its maker put in.
CREATE TABLE assetPoster (
  -- The asset's name, `<project>/<kind>/<id>`.
  asset TEXT PRIMARY KEY NOT NULL,
  posterKey TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  -- The member whose viewer drew it.
  createdBy TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
