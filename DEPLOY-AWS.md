# Quizmat on AWS, step by step

One small server runs everything in Docker: PostgreSQL, Redis, the backend, the website, and Caddy, which handles HTTPS. It takes about 45 minutes, most of it waiting.

```
phone or laptop ── https ──> Caddy ──> /api, /socket.io ──> backend ──> PostgreSQL, Redis
                                  └──> everything else ───> website (nginx)
```

**Cost (rough figures from December 2026; check the [AWS calculator](https://calculator.aws)):** the public address is about $4 a month, a 20 GB disk about $2, snapshots under $1. The `t4g.small` server is free for 750 hours a month [until 31 December 2027](https://aws.amazon.com/ec2/instance-types/t4/), which covers one server running all the time: about **$6 a month** in total. Without that trial the server adds about $15. Look at **Billing and Cost Management > Bills** after two days to see which of the two you pay.

> On the AWS free plan the account is suspended after six months or when the credits run out, whichever comes first. Upgrade to the paid plan before that date, or the site goes down. Remaining credits move along until they expire; the date is under **Billing and Cost Management > Credits**.

## 1. A warning before money is spent

1. Sign in at <https://console.aws.amazon.com>. Turn on MFA for the root user when AWS suggests it.
2. Open **Billing and Cost Management > Budgets > Create budget**. Choose the **Monthly cost budget** template, enter `10` dollars and your email address.

A budget sends an email. It does not stop anything.

## 2. The server

Choose the region closest to your players at the top right, for example Asia Pacific (Mumbai) `ap-south-1`. Accounts made with AWS's newer, simpler sign-up have one fixed region (for India that is Sydney, `ap-southeast-2`); that works too, each tap just takes about a quarter of a second longer. Then **EC2 > Launch instance**:

| Setting | Value |
|---|---|
| Name | `quizmat` |
| Image | Ubuntu Server 24.04 LTS, architecture **64-bit (Arm)** |
| Instance type | `t4g.small` |
| Key pair | Create a new one named `quizmat`, `.pem`. Keep the file safe; you need it only to copy a backup to your laptop |
| Network settings > Edit | Auto-assign public IP: Enable. Create a security group with the three rules below |
| Storage | 20 GiB, gp3 |
| Advanced details > Credit specification | Standard (a busy processor then slows down instead of costing extra) |

| Rule | Port | Source |
|---|---|---|
| HTTP | 80 | Anywhere, `0.0.0.0/0` |
| HTTPS | 443 | Anywhere, `0.0.0.0/0` |
| SSH | 22 | Custom: type `ec2-instance-connect` and pick `com.amazonaws.<your region>.ec2-instance-connect` |

The SSH rule lets only AWS's own "Connect" button in, so nobody on the internet can try passwords or keys.

**A fixed address:** **EC2 > Elastic IPs > Allocate**, then **Actions > Associate** with `quizmat`. Without this the address changes whenever the server is stopped. Write the address down.

## 3. The free name

1. Sign in at <https://www.duckdns.org> and add a name, for example `quizmat`.
2. Put the Elastic IP in its **current ip** field and press **update ip**.

Your site will be `https://quizmat.duckdns.org`. Use your own name in the commands below.

## 4. Install

Select the server in EC2, press **Connect > EC2 Instance Connect > Connect**. In the terminal that opens:

```bash
sudo git clone https://github.com/MITU-DK/Real-Time_AI-Quiz_Builder.git /opt/quizmat
cd /opt/quizmat
sudo bash deploy/aws/setup.sh quizmat.duckdns.org
```

While pull request 1 is not merged, the code is on another branch: run `sudo git checkout frontend-redesign` before the last line.

It asks for the Groq API key and does not show it while you paste. Passwords for the database and the sign-in secret are made on the server and stay there, in `/opt/quizmat/.env`. After about ten minutes it prints `Done`.

If it says the name points to another address, check step 3, wait a minute and run the last line again. Running it twice is safe.

## 5. Check

1. Open your site on a laptop: register, write a quiz, host it.
2. Join with a phone on **mobile data**, not the same Wi-Fi, and play to the end.
3. Generate a quiz with AI.
4. `https://your-name.duckdns.org/ready` shows `"status":"ready"`.

## 6. Daily snapshots

The server keeps the newest 14 database backups in `/var/backups/quizmat`. They are on the same disk, so add a copy outside it: **EC2 > Lifecycle Manager > Create policy > EBS snapshot policy**, default policy, every day, keep 7.

## 7. Looking after it

Connect as in step 4, then `cd /opt/quizmat`.

| Task | Command |
|---|---|
| Update to the newest version | `sudo bash deploy/aws/update.sh` |
| See what is running | `sudo docker compose ps` |
| Read the logs | `sudo docker compose logs --tail 100 backend` |
| Change the Groq key | `sudo nano .env`, then `sudo bash deploy/aws/start.sh` |
| Back up now | `sudo bash deploy/aws/backup.sh` |
| Restore a backup | `sudo bash deploy/aws/restore.sh /var/backups/quizmat/quiz-....dump` |

`update.sh` makes a backup first. A build that fails leaves the running version alone, and a game that is being played goes on.

**A backup on your laptop:** in the security group add a second SSH rule with the source **My IP**. Then, on the laptop, in the folder with the key file:

```bash
chmod 400 quizmat.pem
ssh -i quizmat.pem ubuntu@your-name.duckdns.org "sudo sh -c 'cat \$(ls /var/backups/quizmat/*.dump | tail -1)'" > quizmat.dump
```

Remove the rule afterwards. The file holds teachers' email addresses and password hashes, so keep it private.

**Being told when it is down:** add `https://your-name.duckdns.org/ready` to a free monitor such as UptimeRobot.

## 8. The old Vercel address

The server also serves the website, so the DuckDNS address is enough. To keep the Vercel link working as well:

1. On the server set `EXTRA_ORIGINS=https://real-time-ai-quiz-builder.vercel.app` in `.env` and run `sudo bash deploy/aws/start.sh`.
2. In Vercel, under **Settings > Environment Variables**, set `VITE_API_URL` to `https://your-name.duckdns.org/api` and `VITE_SOCKET_URL` to `https://your-name.duckdns.org`, then redeploy.

## 9. Switching it off

**EC2 > Terminate** the instance, then **release the Elastic IP** (an unused address still costs money), and delete the snapshots and the lifecycle policy. A stopped server still pays for its disk and address.
