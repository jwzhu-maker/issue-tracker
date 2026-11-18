-- A label change keeps issue versions, timestamps and the original activity records intact.
UPDATE issues SET status = 'Open' WHERE status = 'New';
