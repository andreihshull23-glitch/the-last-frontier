import json, struct, numpy as np
CT={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
def load(path):
    d=open(path,'rb').read(); l=struct.unpack('<I',d[12:16])[0]; j=json.loads(d[20:20+l])
    o=20+l; bl=struct.unpack('<I',d[o:o+4])[0]; b=d[o+8:o+8+bl]
    def acc(i):
        a=j['accessors'][i]; v=j['bufferViews'][a['bufferView']]; off=v.get('byteOffset',0)+a.get('byteOffset',0)
        n=NC[a['type']]; arr=np.frombuffer(b,CT[a['componentType']],a['count']*n,off).reshape(a['count'],n); return arr
    def img(i):
        v=j['bufferViews'][j['images'][i]['bufferView']]; return b[v.get('byteOffset',0):v.get('byteOffset',0)+v['byteLength']]
    return j,acc,img
