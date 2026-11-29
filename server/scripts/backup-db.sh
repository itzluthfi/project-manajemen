#!/bin/bash
# ============================================================
# AKKarya PostgreSQL Auto Backup
# Simpan di: /var/www/project-manajement/backups/
# Rotasi: simpan 30 hari terakhir
# ============================================================

BACKUP_DIR="/var/www/project-manajement/backups"
DATE=$(date +%Y%m%d_%H%M%S)
FILENAME="vikunja_${DATE}.sql.gz"
CONTAINER="vikunja-postgres"
PGUSER="vikunja"
PGDB="vikunja"

mkdir -p "$BACKUP_DIR"

# Dump & compress
docker exec $CONTAINER pg_dump -U $PGUSER $PGDB | gzip > "$BACKUP_DIR/$FILENAME"

if [ $? -eq 0 ]; then
  SIZE=$(du -sh "$BACKUP_DIR/$FILENAME" | cut -f1)
  echo "[$(date)] Backup OK: $FILENAME ($SIZE)"
else
  echo "[$(date)] Backup GAGAL!"
  exit 1
fi

# Hapus backup lebih dari 30 hari
find "$BACKUP_DIR" -name "vikunja_*.sql.gz" -mtime +30 -delete
echo "[$(date)] Rotasi selesai. File tersisa: $(ls $BACKUP_DIR | wc -l)"
