CREATE TABLE IF NOT EXISTS restaurants(
 id text PRIMARY KEY, name text NOT NULL, city text NOT NULL, cuisine text NOT NULL,
 description text NOT NULL, lat double precision NOT NULL, lng double precision NOT NULL,
 rating real NOT NULL, open_hours text NOT NULL, is_open boolean NOT NULL, price_band smallint NOT NULL
);
CREATE INDEX IF NOT EXISTS by_city ON restaurants(city);
CREATE TABLE IF NOT EXISTS dishes(
 id text PRIMARY KEY, restaurant_id text NOT NULL REFERENCES restaurants,
 name text NOT NULL, veg_type text NOT NULL, jain_friendly boolean NOT NULL,
 spice_level smallint NOT NULL, allergens text[] NOT NULL, price int NOT NULL CHECK(price>0),
 prep_minutes smallint NOT NULL, rating real NOT NULL
);
CREATE INDEX IF NOT EXISTS by_restaurant ON dishes(restaurant_id);
CREATE TABLE IF NOT EXISTS users(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE, password_hash text,
 profile jsonb NOT NULL, version int NOT NULL DEFAULT 1,
 CHECK((email IS NULL) = (password_hash IS NULL))
);
CREATE TABLE IF NOT EXISTS sessions(
 digest text PRIMARY KEY, owner uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 kind text NOT NULL, expires_at timestamptz NOT NULL, revoked boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS by_principal ON sessions(owner);
CREATE TABLE IF NOT EXISTS carts(
 owner uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 version int NOT NULL DEFAULT 0, restrictions jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS lines(
 owner uuid REFERENCES carts ON DELETE CASCADE, dish_id text REFERENCES dishes,
 quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 99), PRIMARY KEY(owner,dish_id)
);
CREATE TABLE IF NOT EXISTS confirmations(
 digest text PRIMARY KEY, owner uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 cart_version int NOT NULL, profile_version int NOT NULL, snapshot jsonb NOT NULL,
 stage smallint NOT NULL CHECK(stage IN (1,2)), expires_at timestamptz NOT NULL, consumed timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS active_preview ON confirmations(owner) WHERE consumed IS NULL;
CREATE TABLE IF NOT EXISTS orders(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 checkout text NOT NULL UNIQUE REFERENCES confirmations ON DELETE CASCADE,
 total int NOT NULL CHECK(total>0), receipt jsonb NOT NULL, placed_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'PLACED', updated_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS by_customer ON orders(owner,placed_at DESC);
CREATE TABLE IF NOT EXISTS mutations(
 owner uuid REFERENCES users ON DELETE CASCADE, request_id text, fingerprint text NOT NULL,
 result jsonb NOT NULL, PRIMARY KEY(owner, request_id)
);
CREATE TABLE IF NOT EXISTS conversations(
 owner uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE, id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
 state jsonb NOT NULL DEFAULT '{}', revision integer NOT NULL DEFAULT 0, busy_until timestamptz
);
