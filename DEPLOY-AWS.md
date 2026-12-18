# QuizArena on AWS, step by step

One small server runs everything in Docker: PostgreSQL, Redis, the backend, the website, and Caddy, which handles HTTPS. It takes about 45 minutes, most of it waiting.

```
phone or laptop ── https ──> Caddy ──> /api, /socket.io ──> backend ──> PostgreSQL, Redis
                                  └──> everything else ───> website (nginx)
```

**Cost (Mumbai, rough figures from December 2026; check the [AWS calculator](https://calculator.aws)):** `t3.small` about $16 a month, the public address about $4, a 20 GB disk about $2, snapshots under $1. That is about **$23 a month, or $70 for three months**, paid from the credits.

> On the AWS free plan the account closes when the credits or the free period run out, whichever comes first. Look up your date under **Billing and Cost Management > Credits**, and copy a backup to your laptop before it (step 7).

## 1. A warning before money is spent

1. Sign in at <https://console.aws.amazon.com>. Turn on MFA for the root user when AWS suggests it.
2. Open **Billing and Cost Management > Budgets > Create budget**. Choose the **Monthly cost budget** template, enter `30` dollars and your email address.

A budget sends an email. It does not stop anything.

## 2. The server

Choose the region **Asia Pacific (Mumbai) ap-south-1** at the top right, then **EC2 > Launch instance**:

| Setting | Value |
|---|---|
| Name | `quizarena` |
| Image | Ubuntu Server 24.04 LTS, 64-bit (x86) |
| Instance type | `t3.small` |
| Key pair | Create a new one named `quizarena`, `.pem`. Keep the file safe; you need it only to copy a backup to your laptop |
| Network settings > Edit | Auto-assign public IP: Enable. Create a security group with the three rules below |
| Storage | 20 GiB, gp3 |

| Rule | Port | Source |
|---|---|---|
| HTTP | 80 | Anywhere, `0.0.0.0/0` |
| HTTPS | 443 | Anywhere, `0.0.0.0/0` |
| SSH | 22 | Custom: type `ec2-instance-connect` and pick `com.amazonaws.ap-south-1.ec2-instance-connect` |

The SSH rule lets only AWS's own "Connect" button in, so nobody on the internet can try passwords or keys.

**A fixed address:** **EC2 > Elastic IPs > Allocate**, then **Actions > Associate** with `quizarena`. Without this the address changes whenever the server is stopped. Write the address down.

## 3. The free name

1. Sign in at <https://www.duckdns.org> and add a name, for example `quizarena-mitu`.
2. Put the Elastic IP in its **current ip** field and press **update ip**.

Your site will be `https://quizarena-mitu.duckdns.org`. Use your own name in the commands below.

## 4. Install

Select the server in EC2, press **Connect > EC2 Instance Connect > Connect**. In the terminal that opens:

```bash
sudo git clone https://github.com/MITU-DK/Real-Time_AI-Quiz_Builder.git /opt/quizarena
cd /opt/quizarena
sudo bash deploy/aws/setup.sh quizarena-mitu.duckdns.org
```

While pull request 1 is not merged, the code is on another branch: run `sudo git checkout frontend-redesign` before the last line.

It asks for the Groq API key and does not show it while you paste. Passwords for the database and the sign-in secret are made on the server and stay there, in `/opt/quizarena/.env`. After about ten minutes it prints `Done`.

If it says the name points to another address, check step 3, wait a minute and run the last line again. Running it twice is safe.

## 5. Check

1. Open your site on a laptop: register, write a quiz, host it.
2. Join with a phone on **mobile data**, not the same Wi-Fi, and play to the end.
3. Generate a quiz with AI.
4. `https://your-name.duckdns.org/ready` shows `"status":"ready"`.

## 6. Daily snapshots

The server keeps the newest 14 database backups in `/var/backups/quizarena`. They are on the same disk, so add a copy outside it: **EC2 > Lifecycle Manager > Create policy > EBS snapshot policy**, default policy, every day, keep 7.

## 7. Looking after it

Connect as in step 4, then `cd /opt/quizarena`.

| Task | Command |
|---|---|
| Update to the newest version | `sudo bash deploy/aws/update.sh` |
| See what is running | `sudo docker compose ps` |
| Read the logs | `sudo docker compose logs --tail 100 backend` |
| Change the Groq key | `sudo nano .env`, then `sudo bash deploy/aws/start.sh` |
| Back up now | `sudo bash deploy/aws/backup.sh` |
| Restore a backup | `sudo bash deploy/aws/restore.sh /var/backups/quizarena/quiz-....dump` |

`update.sh` makes a backup first. A build that fails leaves the running version alone, and a game that is being played goes on.

**A backup on your laptop:** in the security group add a second SSH rule with the source **My IP**. Then, on the laptop, in the folder with the key file:

```bash
chmod 400 quizarena.pem
ssh -i quizarena.pem ubuntu@your-name.duckdns.org "sudo sh -c 'cat \$(ls /var/backups/quizarena/*.dump | tail -1)'" > quizarena.dump
```

Remove the rule afterwards. The file holds teachers' email addresses and password hashes, so keep it private.

**Being told when it is down:** add `https://your-name.duckdns.org/ready` to a free monitor such as UptimeRobot.

## 8. The old Vercel address

The server also serves the website, so the DuckDNS address is enough. To keep the Vercel link working as well:

1. On the server set `EXTRA_ORIGINS=https://real-time-ai-quiz-builder.vercel.app` in `.env` and run `sudo bash deploy/aws/start.sh`.
2. In Vercel, under **Settings > Environment Variables**, set `VITE_API_URL` to `https://your-name.duckdns.org/api` and `VITE_SOCKET_URL` to `https://your-name.duckdns.org`, then redeploy.

## 9. Switching it off

**EC2 > Terminate** the instance, then **release the Elastic IP** (an unused address still costs money), and delete the snapshots and the lifecycle policy. A stopped server still pays for its disk and address.
