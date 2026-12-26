CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  is_muted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS teams (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  short_name VARCHAR(10) UNIQUE NOT NULL,
  country VARCHAR(100),
  coach VARCHAR(100),
  home_venue VARCHAR(150),
  logo_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS players (
  id BIGSERIAL PRIMARY KEY,
  team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  jersey_number INT,
  role VARCHAR(30) NOT NULL CHECK (role IN ('batsman', 'bowler', 'all_rounder', 'wicket_keeper')),
  batting_style VARCHAR(60),
  bowling_style VARCHAR(60),
  matches_played INT NOT NULL DEFAULT 0,
  runs_scored INT NOT NULL DEFAULT 0,
  wickets_taken INT NOT NULL DEFAULT 0,
  batting_average NUMERIC(6,2) NOT NULL DEFAULT 0,
  strike_rate NUMERIC(6,2) NOT NULL DEFAULT 0,
  economy_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  bio TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
  id BIGSERIAL PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  format VARCHAR(10) NOT NULL DEFAULT 'T20' CHECK (format IN ('T20', 'T10', 'ODI', 'TEST')),
  venue VARCHAR(180) NOT NULL,
  team_a_id BIGINT NOT NULL REFERENCES teams(id),
  team_b_id BIGINT NOT NULL REFERENCES teams(id),
  toss_winner_id BIGINT REFERENCES teams(id),
  toss_decision VARCHAR(10) CHECK (toss_decision IN ('bat', 'bowl')),
  winner_team_id BIGINT REFERENCES teams(id),
  status VARCHAR(20) NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'live', 'break', 'completed')),
  total_overs INT NOT NULL DEFAULT 20,
  current_innings INT NOT NULL DEFAULT 1,
  last_seq BIGINT NOT NULL DEFAULT 0,
  scheduled_at TIMESTAMPTZ NOT NULL,
  status_text VARCHAR(255) DEFAULT 'Scheduled',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS innings (
  id BIGSERIAL PRIMARY KEY,
  match_id BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings_number INT NOT NULL CHECK (innings_number BETWEEN 1 AND 4),
  batting_team_id BIGINT NOT NULL REFERENCES teams(id),
  bowling_team_id BIGINT NOT NULL REFERENCES teams(id),
  runs INT NOT NULL DEFAULT 0,
  wickets INT NOT NULL DEFAULT 0,
  legal_balls INT NOT NULL DEFAULT 0,
  extras INT NOT NULL DEFAULT 0,
  target_runs INT,
  striker_id BIGINT REFERENCES players(id),
  non_striker_id BIGINT REFERENCES players(id),
  current_bowler_id BIGINT REFERENCES players(id),
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (match_id, innings_number)
);

CREATE TABLE IF NOT EXISTS deliveries (
  id BIGSERIAL PRIMARY KEY,
  match_id BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings_id BIGINT NOT NULL REFERENCES innings(id) ON DELETE CASCADE,
  seq BIGINT NOT NULL,
  over_number INT NOT NULL,
  ball_in_over INT NOT NULL,
  batsman_id BIGINT NOT NULL REFERENCES players(id),
  bowler_id BIGINT NOT NULL REFERENCES players(id),
  runs_bat INT NOT NULL DEFAULT 0,
  extras INT NOT NULL DEFAULT 0,
  extra_type VARCHAR(15) CHECK (extra_type IN ('wide', 'no_ball', 'bye', 'leg_bye', 'penalty')),
  is_legal_ball BOOLEAN NOT NULL DEFAULT TRUE,
  is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type VARCHAR(30),
  dismissed_player_id BIGINT REFERENCES players(id),
  fielder_id BIGINT REFERENCES players(id),
  pitch_zone TEXT,
  shot_zone TEXT,
  commentary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, seq)
);

CREATE TABLE IF NOT EXISTS over_predictions (
  id BIGSERIAL PRIMARY KEY,
  match_id BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings_number INT NOT NULL,
  over_number INT NOT NULL,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  predicted_runs INT NOT NULL CHECK (predicted_runs >= 0),
  predicted_wicket BOOLEAN NOT NULL DEFAULT FALSE,
  actual_runs INT,
  actual_wicket BOOLEAN,
  points_awarded INT NOT NULL DEFAULT 0,
  is_settled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, innings_number, over_number, user_id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  match_id BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  moderation_status VARCHAR(20) NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('approved', 'flagged', 'removed')),
  moderation_reason VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qa_interactions (
  id BIGSERIAL PRIMARY KEY,
  match_id BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  qa_type VARCHAR(20) NOT NULL DEFAULT 'ask_match' CHECK (qa_type IN ('ask_match', 'over_break')),
  over_number INT,
  question TEXT NOT NULL,
  answer TEXT,
  grounded_seq BIGINT,
  status VARCHAR(20) NOT NULL DEFAULT 'answered' CHECK (status IN ('pending', 'answered', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_players_team ON players(team_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_match_seq ON deliveries(match_id, seq);
CREATE INDEX IF NOT EXISTS idx_deliveries_innings_over ON deliveries(innings_id, over_number);
CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON over_predictions(match_id, innings_number, over_number);
CREATE INDEX IF NOT EXISTS idx_chat_match_created ON chat_messages(match_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_qa_match_type ON qa_interactions(match_id, qa_type, created_at DESC);