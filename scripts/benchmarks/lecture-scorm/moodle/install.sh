#!/bin/bash
# A Moodle on this computer for moodle.mjs, in a throwaway machine with Ubuntu 24.04 (root, PHP 8.3, network). Never on a real server.
# It installs packages, uses passwords that everybody knows and replaces all the sites and ports of the Apache of the machine.
#   bash install.sh /opt/moodle-test --maquina-descartavel [commit of Moodle]
set -e
place=${1:?Diga a pasta nova}
if [ "$2" != --maquina-descartavel ]; then
  echo 'Este roteiro troca a configuração do Apache e usa senhas de teste. Só rode numa máquina descartável, com --maquina-descartavel no fim.' >&2
  exit 1
fi
if [ -e "$place" ]; then echo "$place já existe." >&2; exit 1; fi
export DEBIAN_FRONTEND=noninteractive
apt-get install -y -q mariadb-server apache2 libapache2-mod-php8.3 php8.3-cli php8.3-{mysql,xml,mbstring,zip,gd,intl,curl,soap} unzip
mkdir -p "$place/data" /run/mysqld && chown mysql /run/mysqld
git clone -q --depth 1 --branch MOODLE_405_STABLE https://github.com/moodle/moodle "$place/moodle"
# The branch moves: with a commit, the Moodle is the one of an older result.
if [ -n "$3" ]; then git -C "$place/moodle" fetch -q --depth 1 origin "$3" && git -C "$place/moodle" checkout -q FETCH_HEAD; fi
echo "Moodle $(git -C "$place/moodle" rev-parse HEAD)"
(setsid mariadbd-safe --user=mysql --bind-address=127.0.0.1 >/dev/null 2>&1 </dev/null &)
sleep 8
mariadb -e "create database moodle default character set utf8mb4 collate utf8mb4_unicode_ci; create user moodle@localhost identified by 'local-test-only'; grant all on moodle.* to moodle@localhost;"
(cd "$place/moodle" && php -d max_input_vars=5000 admin/cli/install.php --lang=en --wwwroot=http://localhost:8085 --dataroot="$place/data" --dbtype=mariadb --dbhost=localhost \
  --dbname=moodle --dbuser=moodle --dbpass=local-test-only --fullname='Moodle de teste' --shortname=teste --adminuser=admin --adminpass='Local-test-1' --adminemail=admin@example.com --non-interactive --agree-license)
printf 'max_input_vars = 5000\n' > /etc/php/8.3/apache2/conf.d/99-moodle.ini
printf 'Listen 127.0.0.1:8085\n' > /etc/apache2/ports.conf
rm -f /etc/apache2/sites-enabled/*
cat > /etc/apache2/sites-enabled/moodle.conf <<C
ServerName localhost
<VirtualHost 127.0.0.1:8085>
  DocumentRoot $place/moodle
  AcceptPathInfo On
  <Directory $place/moodle>
    Require all granted
  </Directory>
</VirtualHost>
C
chown -R www-data "$place/data"; chmod o+r "$place/moodle/config.php"
apachectl start
