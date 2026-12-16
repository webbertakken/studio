-- The app store (connected-apps.md, App store): the owner allows a person an app, and each person installs it
-- themselves; the navigation lists only the apps a person installed, and an app's handed tokens work only for them.
-- One row per app and person: allowed when the row exists, installed when `installedAt` is set. The owner needs no
-- allowance. Each studio owner keeps the apps approved so far, installed; everyone else waits to be allowed.
CREATE TABLE appMember (
  appId TEXT NOT NULL REFERENCES connectedApp(id) ON DELETE CASCADE,
  memberId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  allowedBy TEXT NOT NULL,
  allowedAt INTEGER NOT NULL,
  installedAt INTEGER,
  PRIMARY KEY (appId, memberId)
);

INSERT INTO appMember (appId, memberId, allowedBy, allowedAt, installedAt)
SELECT connectedApp.id, user.id, user.id, CAST(unixepoch('subsec') * 1000 AS INTEGER),
  CAST(unixepoch('subsec') * 1000 AS INTEGER)
FROM connectedApp, user
WHERE connectedApp.status = 'approved' AND user.role = 'owner';
