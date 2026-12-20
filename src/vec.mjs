export class Vector2{constructor(x,y){this.x=x;this.y=y}sub(p){this.x-=p.x;this.y-=p.y;return this}scale(s){this.x*=s;this.y*=s;return this}}
