#!/usr/bin/python3
"""The BMCs of the real packs' nodes, for make lab-packs: one HTTPS server that answers in Redfish for
c001-bmc, c002-bmc and g001-bmc, told apart by the Host header. It plays what bluebanquise-power
(REDFISH.py) and the probe check_bmc ask, and refuses the rest by name, so that a new upstream call shows.

The file /faults/<host>/bmc breaks the BMC of one host: `dead` closes the connection with no answer,
`slow` holds each request until the file goes."""

import json
import select
import ssl
from base64 import b64encode
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOGIN = 'Basic ' + b64encode(b'admin:admin-lab').decode()
ROOT = '/redfish/v1'
SYSTEM = ROOT + '/Systems/1'
CHASSIS = ROOT + '/Chassis/1'
RESET = SYSTEM + '/Actions/ComputerSystem.Reset'
# The power state that each ResetType bluebanquise-power sends leaves behind.
RESETS = {'On': 'On', 'ForceOff': 'Off', 'ForceRestart': 'On'}
# The boot devices it sends, for pxe, disk and bios.
BOOTS = {'Pxe', 'Hdd', 'BiosSetup'}

# Host -> the power state and the boot device of its BMC, from its first request on.
systems = {}


class Bmc(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    # Seconds a connection may stay silent, its TLS handshake included, before its thread ends.
    timeout = 30
    # The host whose BMC is asked and the body it is sent, once a request is read.
    host = '?'
    data = b''

    def play(self):
        self.data = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        self.host = self.headers.get('Host', '').split(':')[0].removesuffix('-bmc')
        while self.fault() == 'slow':
            # A client that waits for its answer sends nothing: a readable connection is one it has closed.
            if select.select([self.connection], [], [], 0.1)[0]:
                self.close_connection = True
                return
        if self.fault() == 'dead':
            self.close_connection = True
            return
        self.answer(*self.redfish(self.path.rstrip('/')))
        # The next request of the connection may be refused before its body is read, and logged.
        self.data = b''

    do_GET = do_PATCH = do_POST = play

    def fault(self):
        try:
            with open(f'/faults/{self.host}/bmc') as file:
                return file.read().strip()
        except FileNotFoundError:
            return None

    def redfish(self, path):
        """The status and the JSON body of the answer, None for no body."""
        call = f'{self.command} {path}'
        # The one resource that Redfish serves without a login.
        if call == f'GET {ROOT}':
            return 200, {'RedfishVersion': '1.17.0', 'Product': 'Lab BMC'}
        if self.headers.get('Authorization') != LOGIN:
            return 401, error('wrong or missing login')

        system = systems.setdefault(self.host, {'power': 'On', 'boot': 'None'})
        if call in (f'GET {ROOT}/Systems', f'GET {ROOT}/Chassis'):
            return 200, {'Members': [{'@odata.id': f'{path}/1'}]}
        # Asked by the report that bluebanquise-power writes when an action fails (debug_bmc).
        if call == f'GET {ROOT}/Managers':
            return 200, {'Members': []}
        if call == f'GET {CHASSIS}':
            return 200, {'Id': '1', 'Status': {'Health': 'OK'}}
        if call == f'GET {SYSTEM}':
            return 200, {
                '@odata.etag': f'W/"{system["power"]}-{system["boot"]}"',
                'Id': '1',
                'PowerState': system['power'],
                'Boot': {'BootSourceOverrideTarget': system['boot']},
                'Status': {'Health': 'OK', 'HealthRollup': 'OK'},
            }
        if call == f'PATCH {SYSTEM}':
            device = text_in(self.data, 'Boot', 'BootSourceOverrideTarget')
            if device not in BOOTS:
                return 400, not_played(call, self.data)
            system['boot'] = device
            return 200, {}
        if call == f'POST {RESET}':
            reset = text_in(self.data, 'ResetType')
            if reset not in RESETS:
                return 400, not_played(call, self.data)
            system['power'] = RESETS[reset]
            return 204, None
        return 404, error(f'not played: {call}')

    def answer(self, status, body):
        data = b'' if body is None else json.dumps(body).encode()
        self.send_response(status)
        if body is not None:
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_request(self, code, size=None):
        # Refusals only: the worker reads every power state every 3 seconds.
        if int(code) >= 400:
            body = self.data.decode(errors='replace')
            self.log_message('%s-bmc: "%s" %s, body %r', self.host, self.requestline, code, body)


def text_in(data, *names):
    """The text under these names in a JSON body, None when the body has none there."""
    try:
        value = json.loads(data)
        for name in names:
            value = value[name]
    except (ValueError, LookupError, TypeError):
        return None
    return value if isinstance(value, str) else None


def error(message):
    return {'error': {'code': 'Base.1.0.GeneralError', 'message': message}}


def not_played(call, data):
    return error(f'not played: {call} with the body {data.decode(errors="replace")!r}')


server = ThreadingHTTPServer(('', 443), Bmc)
tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
tls.load_cert_chain('/etc/lab-bmc/cert.pem', '/etc/lab-bmc/key.pem')
# The handshake waits for the connection's own thread: a client that never ends its own holds nobody.
server.socket = tls.wrap_socket(server.socket, server_side=True, do_handshake_on_connect=False)
server.serve_forever()
