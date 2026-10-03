#!/usr/bin/env python3
"""Read the supplied single-track MODE1/2352 ISO 9660 image without mounting it."""
import argparse
import hashlib
import json
import struct
from pathlib import Path

class Disc:
    def __init__(self, path):
        self.file = open(path, 'rb')
        self.size = Path(path).stat().st_size
        if self.size % 2352:
            raise ValueError('Image is not a whole number of raw sectors')
        pvd = self.read(16, 2048)
        if pvd[:7] != b'\x01CD001\x01':
            raise ValueError('Expected ISO 9660 primary volume descriptor')
        self.root = self.record(pvd[156:190])

    def read(self, lba, length):
        if lba < 0 or length < 0 or (lba + (length + 2047)//2048)*2352 > self.size:
            raise ValueError('Extent outside image')
        out = bytearray()
        for sector in range((length+2047)//2048):
            self.file.seek((lba+sector)*2352)
            raw = self.file.read(2352)
            if raw[:12] != b'\x00'+b'\xff'*10+b'\x00' or raw[15] != 1:
                raise ValueError('Expected raw Mode 1 sector')
            out.extend(raw[16:2064])
        return bytes(out[:length])

    @staticmethod
    def record(raw):
        if len(raw)<34:
            raise ValueError('Short ISO directory record')
        lba, size = struct.unpack_from('<I',raw,2)[0], struct.unpack_from('<I',raw,10)[0]
        if lba != struct.unpack_from('>I',raw,6)[0] or size != struct.unpack_from('>I',raw,14)[0]:
            raise ValueError('ISO endian copies disagree')
        if raw[25] & 0x80:
            raise ValueError('Multi-extent files unsupported')
        name = raw[33:33+raw[32]]
        return {'name':name, 'lba':lba, 'size':size, 'directory': bool(raw[25]&2)}

    def walk(self, directory=None, prefix='', visited=None):
        directory = directory or self.root
        visited = set() if visited is None else visited
        if directory['lba'] in visited:
            raise ValueError('Cyclic/repeated directory extent')
        visited.add(directory['lba'])
        data = self.read(directory['lba'], directory['size'])
        pos = 0
        while pos < len(data):
            length = data[pos]
            if not length:
                pos = (pos//2048+1)*2048
                continue
            rec = self.record(data[pos:pos+length]); pos += length
            if rec['name'] in (b'\x00',b'\x01'):
                continue
            name = rec['name'].decode('ascii').split(';')[0]
            path = prefix + name
            if rec['directory']:
                yield from self.walk(rec, path+'/', visited)
            else:
                payload = self.read(rec['lba'],rec['size'])
                row = {'path':path,'lba':rec['lba'],'size':rec['size'],
                       'sha256':hashlib.sha256(payload).hexdigest(),'prefix_hex':payload[:24].hex()}
                if payload[:3] == b'RNC' and len(payload)>=18:
                    row['rnc']={'method':payload[3], 'unpacked_size':int.from_bytes(payload[4:8],'big'),
                                'packed_size':int.from_bytes(payload[8:12],'big'),
                                'unpacked_crc':int.from_bytes(payload[12:14],'big'),
                                'packed_crc':int.from_bytes(payload[14:16],'big')}
                yield row

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image',type=Path)
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    disc=Disc(args.image)
    rows=sorted(disc.walk(),key=lambda row:row['path'])
    result=json.dumps(rows,indent=2)+'\n'
    if args.output:
        args.output.write_text(result)
    else:
        print(result,end='')
