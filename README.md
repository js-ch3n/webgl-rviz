# WebGL RViz

在浏览器里看 ROS 1 点云、轨迹、地图和 TF。适合在 WSL2 中跑 FAST-LIO，在 Windows 的 Edge 或 Chrome 里旋转、缩放和测量。也可以在 Linux 桌面使用。

[快速启动](#快速启动) · [让 rviz 默认打开网页版](#让-rviz-默认打开网页版) · [接入 launch](#接入-launch) · [常见问题](#常见问题)

![模拟点云与里程计的网页实测截图](docs/preview.png)

## 快速启动

已在 **Ubuntu 20.04 / ROS 1 Noetic / Python 3 / WSL2** 上测试。先安装 ROS Noetic，然后在 Ubuntu 的 Bash 里运行下列命令。若当前终端已加载 ROS 和自定义工作空间，可跳过第一行。

```bash
source /opt/ros/noetic/setup.bash
git clone https://github.com/js-ch3n/webgl-rviz.git "$HOME/workspace/webgl-rviz"
cd "$HOME/workspace/webgl-rviz"
./webgl-rviz
```

浏览器会自动打开 [http://127.0.0.1:8765/](http://127.0.0.1:8765/)。保留启动终端。若没有弹出浏览器，手动访问终端打印的地址即可。查看器只监听本机，前端依赖已随仓库提供，无需 npm、CDN、rosbridge 或编译 FAST-LIO。

- 如果**已经运行建图或回放**，在连接同一 ROS Master 的终端执行 `~/workspace/webgl-rviz/webgl-rviz`。如果此端口已经运行兼容的 Web RViz，会直接复用现有页面服务。
- 如果**还没有 ROS Master**，在默认本机配置下启动器通过 `roslaunch` 启动 Master。再打开一个加载了 ROS 环境的终端，启动建图或执行 `rosbag play /你的路径/数据.bag`。查看器本身不做建图。
- 要**停止服务**，在启动终端按 `Ctrl+C`。若此次启动同时启动了 Master，它也会一并退出。希望建图独立运行时，建议先启动建图，再开查看器。

如果只安装了精简 ROS 环境，按需补齐依赖。

```bash
sudo apt install git python3-numpy python3-rospkg ros-noetic-roslaunch \
  ros-noetic-rospy ros-noetic-roslib ros-noetic-tf2-ros ros-noetic-std-msgs \
  ros-noetic-geometry-msgs ros-noetic-sensor-msgs ros-noetic-nav-msgs \
  ros-noetic-visualization-msgs
```

## 让 rviz 默认打开网页版

**仅影响加载了配置的 Bash 终端**。通过 Bash 函数把 `rviz` 指向本仓库的启动器，原生程序仍保留在 `/opt/ros/noetic/bin/rviz`。以下步骤假设仓库按上文克隆到了 `~/workspace/webgl-rviz`。如果目录不同，请相应替换路径。

### 先在当前终端试用

```bash
source /opt/ros/noetic/setup.bash
source "$HOME/workspace/webgl-rviz/shell/rviz.bash"
type rviz
rviz
```

`type rviz` 应显示一个函数。`which rviz` 可能仍显示原生可执行文件的路径，检查 Bash 的实际解析结果请用 `type rviz`。

### 以后每次打开终端都生效

先确保 `~/.bashrc` 已加载 ROS 环境（例如 `source /opt/ros/noetic/setup.bash`）。下面的命令会在文件末尾添加一行，重复执行不会重复写入。

```bash
line='source "$HOME/workspace/webgl-rviz/shell/rviz.bash"'
grep -Fxq "$line" "$HOME/.bashrc" || printf '\n%s\n' "$line" >> "$HOME/.bashrc"
source "$HOME/workspace/webgl-rviz/shell/rviz.bash"
```

此后可以在任何目录使用以下命令。

| 命令 | 作用 |
| --- | --- |
| `rviz` | 启动或重新打开网页版，默认端口 8765 |
| `rviz --port 8877` | 使用 [http://127.0.0.1:8877/](http://127.0.0.1:8877/) |
| `rviz --no-browser` | 启动服务并打印地址，不自动打开浏览器 |
| `rviz-native` 或 `command rviz` | 直接运行原生 ROS RViz |
| `rviz-native -d /path/to/config.rviz` | 用原生 RViz 加载配置文件 |

网页版不读取原生 `.rviz` 配置。若你已定义同名 Bash 别名或函数，加载此脚本会在当前终端覆盖它们。脚本不会替换 ROS 文件，也不会改变 `rosrun rviz rviz` 或其他 launch 中的 `<node pkg="rviz" ...>`。需要让 launch 自动启动网页版时，见下一节。

### 恢复原生 rviz

当前终端取消映射。

```bash
unset -f rviz rviz-native
unset _WEBGL_RVIZ_DIR
type rviz
```

如果此前写入了 `~/.bashrc`，再从该文件删除 `source "$HOME/workspace/webgl-rviz/shell/rviz.bash"` 这一行，保存后新开终端。已启动的网页服务不会被这一步关闭。

## 接入 launch

仓库名为 `webgl-rviz`，ROS 包名为 **`webgl_rviz`**。独立启动器自动设置自己的搜索路径。若要直接用 `roslaunch` 或从其他包引用，在启动它们的终端先让 ROS 找到本包。

```bash
source /opt/ros/noetic/setup.bash
# 如果有自己的 catkin 工作空间，在这里加载其 devel/setup.bash
export ROS_PACKAGE_PATH="$HOME/workspace/webgl-rviz:$ROS_PACKAGE_PATH"
rospack find webgl_rviz
roslaunch webgl_rviz webgl_rviz.launch
```

如果把仓库克隆在 catkin 工作空间的 `src/` 目录下，也可正常构建并加载工作空间，省略上述 `export`。若要更换端口并关闭自动打开浏览器的功能，可以这样启动。

```bash
roslaunch webgl_rviz webgl_rviz.launch port:=8877 open_browser:=false
```

要让 FAST-LIO 等项目启动时一起打开网页，可在现有 `<launch>` 中加入以下片段，关闭原来启动原生 RViz 的节点或将其放在互斥条件下。

```xml
<arg name="web_viewer" default="true" />
<include if="$(arg web_viewer)" file="$(find webgl_rviz)/launch/webgl_rviz.launch">
  <arg name="port" value="8765" />
  <arg name="open_browser" value="true" />
</include>
```

同一端口只启动一个服务。若已有旧版 FAST-LIO 集成节点 `mid360_web.py`，可直接复用，或先禁用旧节点再添加上述片段。已有服务时直接运行 `rviz` 会检查并复用它，直接调用 `roslaunch` 不执行这一步检查。

## 显示数据

1. 默认订阅 `/cloud_registered` 和 `/Odometry`，固定坐标系是 `camera_init`。FAST-LIO 关闭 `path_en` 时，仍可由里程计画出轨迹。
2. 点击 **添加话题** 或按 `A`，按名称或消息类型搜索，可同时选中多个话题。点击图层名展开属性，切换话题、调色、设置点大小、抽稀或移除图层。取消勾选会清空该图层并停订。
3. 若图层提示 **无 TF**，可点击提示切换到消息的 `frame_id`。例如可在 `livox_frame` 下查看原始 Livox 扫描。在同一视图叠加多个坐标系的数据需要有效的 TF 变换，切换固定坐标系会清空旧的显示缓存。
4. 左键旋转、右键平移、滚轮缩放，双击聚焦。正交视角可左键平移。点击右上角坐标轴切换方向。视角下拉菜单可选第一人称或保存当前视角，跟随菜单可选择位姿话题。
5. 图层和收藏保存在当前浏览器的本地存储中。更换端口或主机名后，浏览器会将其视为另一个站点。可通过 **显示设置 → 恢复默认图层和设置** 重置图层。

| 按键 | 功能 |
| --- | --- |
| `1`、`2`、`3`、`4` | 轨道、俯视、正视、侧视 |
| `5` | 跟随位姿 |
| `F`、`R` | 全览、复位 |
| `P`、`M`、`Esc` | 选点、测距、返回移动工具 |
| 空格 | 暂停或继续显示，ROS 和录包仍运行 |

### 支持范围

| 显示类型 | ROS 消息 |
| --- | --- |
| 点云和扫描 | `sensor_msgs/PointCloud2`、`sensor_msgs/LaserScan`、`livox_ros_driver/CustomMsg`、`livox_ros_driver2/CustomMsg` |
| 位姿、轨迹和点 | `nav_msgs/Odometry`、`nav_msgs/Path`、`geometry_msgs/PoseStamped`、`PoseWithCovarianceStamped`、`PoseArray`、`PointStamped` |
| 地图和标记 | `nav_msgs/OccupancyGrid`、常用 `visualization_msgs/Marker` 和 `MarkerArray` 形状 |
| 坐标系和其他消息 | `/tf`、`/tf_static`、接收统计，部分消息可预览字段 |

这是只读查看器。不会发布导航目标、初始位姿或机器人控制指令。暂不加载原生 RViz 插件、外部网格模型或协方差椭球。测距优先吸附显示中的点云，未命中时会标出参考平面。

## 常见问题

- **页面只有网格？** 先用 `rostopic list` 和 `rostopic hz /cloud_registered` 确认发布状态。只有原始雷达数据的录包不会自行产生 FAST-LIO 建图话题。检查查看器和数据源的 `ROS_MASTER_URI` 是否一致。
- **网页没有自动打开？** WSL 使用 Windows 的 `cmd.exe`，Linux 桌面尝试 `xdg-open`。也可手动打开终端打印的地址。若 8765 被其他程序占用，用 `--port 8877`。
- **旋转时卡顿？** 先确认浏览器启用了 WebGL 硬件加速，再降低点云累积上限，或在图层里选择保留 1/2、1/4、1/8 的点。每页最多 16 个话题，每帧点云最多采样 24,000 点。默认建图图层累积上限为 120 万点。图层 Hz 是消息接收频率，右下角 FPS 是实际重绘频率，静止时会暂停重绘。
- **更新后仍是旧页面？** 网页资源在服务启动时加载。在对应终端按 `Ctrl+C` 停止旧服务，更新代码后重启并刷新。若服务由建图 launch 管理，先确认停止它是否会影响正在进行的建图。

## 自检和第三方资源

在已加载 ROS Noetic 的终端中，从仓库根目录运行 `python3 -m unittest discover -s tests -v`。测试涵盖 Bash 命令切换、服务复用、PointCloud2 和 Livox 数据解析。

本仓库随附 Three.js r128 和 OrbitControls，其 MIT 许可见 [web/THREE-LICENSE.txt](web/THREE-LICENSE.txt)。截图使用模拟数据。
