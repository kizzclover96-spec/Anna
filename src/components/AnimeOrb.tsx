interface AnimeOrbProps {
  variant: "pill" | "floating";
}

export function AnimeOrb({ variant }: AnimeOrbProps) {
  return (
    <div className={`anna-orb anna-anime-orb anna-anime-orb--${variant}`}>
      <div className="anna-orb-3d">
        {/* Glossy sphere */}
        <div className="anna-orb-sphere">
          <div className="anna-orb-highlight" />
          <div className="anna-orb-shine" />
        </div>

        {/* 3D curly hair */}
        <div className="anna-hair" aria-hidden="true">
          <span className="curl c1" />
          <span className="curl c2" />
          <span className="curl c3" />
          <span className="curl c4" />
          <span className="curl c5" />
          <span className="curl c6" />
          <span className="curl c7" />
          <span className="curl c8" />
          <span className="curl c9" />
          <span className="curl c10" />
          <span className="curl c11" />
          <span className="curl c12" />
          <span className="curl c13" />
          <span className="curl c14" />
        </div>

        {/* Face */}
        <div className="anna-face-3d">
          {/* Eyes */}
          <div className="anna-eyes">
            <div className="anna-eye">
              <div className="anna-pupil">
                <span />
              </div>
            </div>

            <div className="anna-eye">
              <div className="anna-pupil">
                <span />
              </div>
            </div>
          </div>

          {/* Glasses */}
          <div className="anna-glasses">
            <div className="anna-glass left">
              <div className="glass-reflection" />
            </div>

            <div className="glasses-bridge" />

            <div className="anna-glass right">
              <div className="glass-reflection" />
            </div>

            <div className="glasses-arm left-arm" />
            <div className="glasses-arm right-arm" />
          </div>

          {/* Nose */}
          <div className="anna-nose" />

          {/* Blush */}
          <div className="anna-blush left" />
          <div className="anna-blush right" />

          {/* Smile */}
          <div className="anna-smile">
            <span />
          </div>
        </div>
      </div>
    </div>
  );
}