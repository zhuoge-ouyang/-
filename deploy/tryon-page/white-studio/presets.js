export const base={mm:70,dist:4.14,high:1.05,aim:.864,angle:0,shift:0,pose:0,ratio:.75,turn:0}
export const presets=[
['正面全身',{}],
['侧身半身',{mm:85,dist:2.5,high:1.37,aim:1.347,angle:32,shift:-5,pose:2,turn:-9}],
['低机位迈步',{mm:35,dist:2.26,high:.47,aim:.747,angle:-23,pose:1,turn:35}],
['抬手近景',{mm:85,dist:1.52,high:1.68,aim:1.57,angle:-16,shift:5,pose:3}],
['高位俯拍',{mm:40,dist:2.14,high:2.62,aim:1.065,angle:29,pose:0}],
['横幅留白',{mm:50,dist:4.7,high:1.1,aim:.931,angle:17,shift:23,ratio:1.5,pose:1,turn:-36}],
].map(([name,obj])=>({name,...base,...obj}))
