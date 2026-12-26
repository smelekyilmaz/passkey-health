export class ProfileRepository {
  constructor(database) {
    this.find = database.prepare(`
      SELECT display_name AS displayName, email, COALESCE(avatar_color, 'teal') AS avatarColor,
        COALESCE(specialty, 'Genel Tıp') AS specialty, consultation_fee AS fee,
        experience_years AS experienceYears, bio
      FROM users WHERE id = ?
    `);
    this.emailOwner = database.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?');
    // Değer değişmediyse satır yazılmaz.
    this.save = database.prepare(`
      UPDATE users SET display_name = @displayName, email = @email, avatar_color = @avatarColor, updated_at = @now
      WHERE id = @userId AND (display_name IS NOT @displayName OR email <> @email
        OR COALESCE(avatar_color, 'teal') <> @avatarColor)
    `);
  }
}
