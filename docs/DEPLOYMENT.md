# Deployment — Ubuntu VPS with nginx and pm2

Status: written from the plan; not yet run on a server.
Last updated: 2026-12-03

Domain: `lbisimulator.raceinnovations.in`. The code reaches the server through GitHub.

## 0. Before the server: DNS and GitHub

1. **DNS.** In the DNS settings of `raceinnovations.in`, add an A record: name `lbisimulator`, value the VPS's IP address. Check with `ping lbisimulator.raceinnovations.in`.
2. **GitHub.** Create a new **private** repository. On the development computer, in the project folder:

```bash
git init
git add .
git status          # check that .env, node_modules, .next and storage are NOT listed
git commit -m "LBI vehicle simulation"
git branch -M main
git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPO.git
git push -u origin main
```

`.env` holds the passwords and keys. It is ignored by git and must never be pushed; the server gets its own `.env`, typed in by hand (step 4).

## 1. What the server needs

- Ubuntu 22.04 or later, 1 GB RAM minimum (2 GB recommended; the build is the heaviest step)
- Node.js 22, MySQL 8, nginx, pm2
- A domain name pointing at the server. **HTTPS is required**: browsers only allow video export on secure pages.

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs nginx mysql-server
sudo npm install -g pm2
```

## 2. Database

```bash
sudo mysql
```
```sql
CREATE DATABASE lbi_vehicle_sim CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'lbi_sim'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
GRANT ALL PRIVILEGES ON lbi_vehicle_sim.* TO 'lbi_sim'@'localhost';
FLUSH PRIVILEGES;
```

## 3. S3 bucket

1. Create a private bucket (block all public access). Files are served through the app, never directly from S3.
2. Create an IAM user with this policy and generate an access key:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::YOUR-BUCKET-NAME/*"
    }
  ]
}
```

## 4. App

```bash
sudo mkdir -p /var/www/lbi-vehicle-sim && sudo chown $USER /var/www/lbi-vehicle-sim
git clone https://github.com/YOUR-ACCOUNT/YOUR-REPO.git /var/www/lbi-vehicle-sim
cd /var/www/lbi-vehicle-sim
cp .env.example .env
nano .env
```

Set in `.env`:

| Setting | Value |
|---|---|
| `DATABASE_URL` | `mysql://lbi_sim:PASSWORD@127.0.0.1:3306/lbi_vehicle_sim` |
| `APP_PASSWORD` | The sign-in password for the team |
| `AUTH_SECRET` | Output of `openssl rand -hex 32` |
| `S3_BUCKET`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | From step 3 |
| `GOOGLE_MAPS_API_KEY` | Optional |
| `ANTHROPIC_API_KEY` | Optional. Turns on drawing reading by Claude |

Use a new `AUTH_SECRET` and a strong `APP_PASSWORD` on the server; do not copy them from the development computer.

Then:

```bash
npm ci
npm run db:migrate
npm run build
pm2 start ecosystem.config.js
pm2 save
pm2 startup      # run the command it prints, so the app starts after a reboot
```

The app now listens on `127.0.0.1:3000`.

**If port 3000 is already used by another app on the server** (check with `pm2 list` and `sudo ss -ltnp | grep 3000`), put a free port in `.env` as `PORT=3110` (or start with `PORT=3110 pm2 start ecosystem.config.js`) and use the same number in the nginx file below. After changing the port, the process must be created again, because pm2 keeps the old settings on a plain restart:

```bash
pm2 delete lbi-vehicle-sim
pm2 start ecosystem.config.js
pm2 save
```

`npm run db:migrate` creates all the tables: the original ones, the settings table and the share link table.

On a server with 1 GB of memory the build can run out. If it is killed, add swap first: `sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`.

## 5. nginx

`/etc/nginx/sites-available/lbi-vehicle-sim`:

```nginx
server {
    listen 80;
    server_name lbisimulator.raceinnovations.in;

    client_max_body_size 30m;   # drawing uploads are limited to 25 MB by the app

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 180s;    # reading a drawing with Claude can take over a minute
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/lbi-vehicle-sim /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

## 6. HTTPS

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d lbisimulator.raceinnovations.in
```

Certbot edits the nginx file and renews the certificate automatically.

The session cookie is marked secure in production, so sign-in only works over https. For a first test by IP address over plain http, add `INSECURE_COOKIES=1` to `.env` and restart; remove it once https is in place. Video export will not work until then.

## 7. Updating

```bash
cd /var/www/lbi-vehicle-sim
git pull
npm ci
npm run db:migrate
npm run build
pm2 restart lbi-vehicle-sim
```

## 8. Checks after deployment

| Check | Expected |
|---|---|
| Open the https address | Sign-in page |
| Sign in | Projects page |
| Create a vehicle from the sample PDFs and save | Vehicle appears in the list; the drawing link opens the PDF (confirms S3) |
| Open a location | Map tiles load |
| Share a location and open the link in a private window | The view-only page, with no sign-in |
| Settings page: change a value and save | "Saved" (confirms the settings table) |
| Export video | An MP4 downloads |
| `pm2 logs lbi-vehicle-sim` | No errors |

## 9. Backups

- Database: `mysqldump lbi_vehicle_sim > backup.sql` on a schedule.
- Files: enable versioning on the S3 bucket.

## 10. Bringing the existing data across (optional)

The projects, vehicles and locations made on the development computer live in its own MySQL. To start the server with them:

```bash
# on the development computer
mysqldump -u USER -p lbi_vehicle_sim > lbi-data.sql
# copy lbi-data.sql to the server, then on the server, after step 4:
mysql -u lbi_sim -p lbi_vehicle_sim < lbi-data.sql
```

The drawings and photos are in the S3 bucket. If the server uses the **same bucket**, they are already there. If it uses a new bucket, copy the objects across in the AWS console first. Without this step the server simply starts empty.

