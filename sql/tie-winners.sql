-- Lets a tied matchup record every bowler who advances. Safe to re-run.
ALTER TABLE matchup_results ADD COLUMN IF NOT EXISTS winner_positions INTEGER[];
