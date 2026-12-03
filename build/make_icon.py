from PIL import Image
src = Image.open("build/icon-source.png").convert("RGBA")
# 统一裁成正方形并缩放到 1024
side = min(src.size)
src = src.crop(((src.width-side)//2, (src.height-side)//2, (src.width+side)//2, (src.height+side)//2))
big = src.resize((1024,1024), Image.LANCZOS)
big.save("build/icon.png")
sizes = [(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)]
big.save("build/icon.ico", format="ICO", sizes=sizes)
print("ok", big.size)
