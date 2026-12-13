"""All built-in indicator plugins."""

from .flagship import (
    AtrTrailPlugin,
    BestAutoMaPlugin,
    DoubleRiverPlugin,
    KdjSwingPlugin,
    Mtf3KPlugin,
    StepLinesPlugin,
    SuperTrendPlugin,
    UsmaPlugin,
    WmaResoPlugin,
)
from .subcharts import (
    BbpRsiPlugin,
    MacdPlugin,
    RsiPlugin,
    RsMacdPlugin,
    TowerPlugin,
    VolumePlugin,
)

__all__ = [
    "AtrTrailPlugin",
    "BbpRsiPlugin",
    "BestAutoMaPlugin",
    "DoubleRiverPlugin",
    "KdjSwingPlugin",
    "MacdPlugin",
    "Mtf3KPlugin",
    "RsMacdPlugin",
    "RsiPlugin",
    "StepLinesPlugin",
    "SuperTrendPlugin",
    "TowerPlugin",
    "UsmaPlugin",
    "VolumePlugin",
    "WmaResoPlugin",
]
