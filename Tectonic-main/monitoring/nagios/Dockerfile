FROM jasonrivers/nagios:latest

USER root
RUN apt-get update && apt-get install -y --no-install-recommends curl python3 && rm -rf /var/lib/apt/lists/*

COPY check_tectonic_autoscaler.py /opt/nagios/libexec/check_tectonic_autoscaler.py
COPY tectonic_event_handler.sh /opt/nagios/libexec/tectonic_event_handler.sh
COPY tectonic.cfg /opt/nagios/etc/objects/tectonic.cfg

RUN chmod +x /opt/nagios/libexec/check_tectonic_autoscaler.py /opt/nagios/libexec/tectonic_event_handler.sh \
 && chown nagios:nagios /opt/nagios/libexec/check_tectonic_autoscaler.py /opt/nagios/libexec/tectonic_event_handler.sh /opt/nagios/etc/objects/tectonic.cfg \
 && grep -q "tectonic.cfg" /opt/nagios/etc/nagios.cfg || echo "cfg_file=/opt/nagios/etc/objects/tectonic.cfg" >> /opt/nagios/etc/nagios.cfg \
 && sed -i 's/^enable_event_handlers=.*/enable_event_handlers=1/' /opt/nagios/etc/nagios.cfg \
 && sed -i 's/^interval_length=.*/interval_length=5/' /opt/nagios/etc/nagios.cfg \
 && sed -i 's/^use_authentication=.*/use_authentication=0/' /opt/nagios/etc/cgi.cfg \
 && sed -i 's/^#default_user_name=.*/default_user_name=nagiosadmin/' /opt/nagios/etc/cgi.cfg \
 && sed -i 's/^refresh_rate=.*/refresh_rate=5/' /opt/nagios/etc/cgi.cfg \
 && sed -i 's/Require valid-user/Require all granted/g' /etc/apache2/sites-available/nagios.conf
